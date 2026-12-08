"""中英文端到端跨模型横向对比脚本（网页云端 vs 本地 Qwen3.5 vs 本地 Qwen4）：

用同一份严格 1:1 中英对照多轮考题（cases/compare-v1.jsonl，15 组中文 + 15 组英文 = 30 组），
在完整 Copilot（dispatcher + intake + team_plan/review + plan_trip + qa/writer）下对比各模型的：
- 总通过率、中文组通过率、英文组通过率、单轮通过率
- P50 / P95 单轮耗时、模型调用次数、编造拦截/退回数（dropped + qa_fallback + writer_fallback）
- 规则兜底补全数、千次对话 FinOps 估算成本

用法：
  python copilot/eval/compare_models.py                         # 实时跑完默认 4 组模型并保存录音与报告
  python copilot/eval/compare_models.py --models gemini:gemini-3.5-flash-lite,ollama:qwen3.5:35b-a3b-q4_K_M,ollama:qwen4:35b-a3b-q4_K_M
  python copilot/eval/compare_models.py --lang zh --limit 6     # 先只跑前 6 组中文试水
  python copilot/eval/compare_models.py --replay                # 零费用回放已录好的 compare-v1 录音重算对比表
  python copilot/eval/compare_models.py --dry-run               # 只校验考题与模型配置，不发真请求
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import statistics
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

os.environ.setdefault("COPILOT_SOURCE", "eval")
os.environ.setdefault("COPILOT_LIVE", "0")

import conversation  # noqa: E402
from guard import StopEarly, safe_name  # noqa: E402
from nps_copilot import monitor  # noqa: E402
from nps_copilot.pipeline import Session  # noqa: E402
from nps_copilot.providers import (  # noqa: E402
    OllamaProvider,
    ProviderError,
    RecordingProvider,
    ReplayProvider,
    make_provider,
)

DEFAULT_MODELS = [
    ("云端 Gemini", "gemini:gemini-3.5-flash-lite"),
    ("云端 DeepSeek", "deepseek:deepseek-flash"),
    ("本地 Qwen3.5 (35B-A3B)", "ollama:qwen3.5:35b-a3b-q4_K_M"),
    ("本地 Qwen4 (35B-A3B)", "ollama:qwen4:35b-a3b-q4_K_M"),
]
CASES = HERE / "cases" / "compare-v1.jsonl"


def detect_ollama_host() -> str:
    """优先使用明确设置的 OLLAMA_HOST_URL；否则自动探测本地 11434 / 11435。"""
    if env := os.environ.get("OLLAMA_HOST_URL", "").strip():
        return env.rstrip("/")
    for port in (11434, 11435):
        url = f"http://127.0.0.1:{port}"
        try:
            with urllib.request.urlopen(f"{url}/api/tags", timeout=1.5) as resp:
                data = json.loads(resp.read())
                if data.get("models") is not None:
                    return url
        except OSError:
            continue
    return "http://127.0.0.1:11434"


def build_provider(spec: str, cases_stem: str, record: bool, replay: bool, ollama_host: str):
    """按 提供方[:型号] 构造真实模型 / 录音器 / 回放器。"""
    kind, _, model = spec.strip().partition(":")
    rec_name = f"{safe_name(model or kind)}-{cases_stem}.jsonl"
    rec_path = HERE / "recordings" / rec_name
    if replay:
        return ReplayProvider(rec_path), rec_path
    if kind == "ollama":
        inner = OllamaProvider(model=model or "qwen3.5:35b-a3b-q4_K_M", host=ollama_host)
    else:
        inner = make_provider(spec, chat=False)
    # 单组对比评测使用 batch 限速（更稳）但防止连续报错空耗太久
    provider = StopEarly(inner)
    if record:
        rec_path.unlink(missing_ok=True)
        provider = RecordingProvider(provider, rec_path)
    return provider, rec_path


def parse_models(raw: str | None) -> list[tuple[str, str]]:
    if not raw:
        return list(DEFAULT_MODELS)
    out = []
    for item in (part.strip() for part in raw.split(",") if part.strip()):
        label = item.split(":", 1)[1] if ":" in item else item
        out.append((label, item))
    return out


def _case_lang(case: dict) -> str:
    if case.get("lang") in ("zh", "en"):
        return case["lang"]
    uid = case.get("id", "")
    if "-en-" in uid or uid.endswith("-en"):
        return "en"
    return "zh"


def evaluate_model(label: str, spec: str, cases: list[dict], provider) -> dict:
    """跑完一组中英文全链路对话并统计准确率、延迟、防编造与成本指标。"""
    results = []
    turn_ms: list[int] = []
    total_calls = 0
    dropped = 0
    rule_fills = 0
    qa_fallbacks = 0
    writer_fallbacks = 0
    total_cost = 0.0
    failures: list[dict] = []

    for idx, case in enumerate(cases, 1):
        lang = _case_lang(case)
        session = Session(provider, case.get("reference", conversation.REFERENCE), log=False)
        case_ok = True
        turns_out = []
        for t_idx, step in enumerate(case["turns"], 1):
            start = time.perf_counter()
            try:
                reply = session.send(step["user"])
            except ProviderError as err:
                msg = f"模型调用失败：{err}"
                case_ok = False
                turns_out.append({"ok": False, "problems": [msg]})
                failures.append({"id": case["id"], "lang": lang, "turn": t_idx, "problems": [msg]})
                break
            elapsed = round((time.perf_counter() - start) * 1000)
            problems = conversation.check(step.get("expect", {}), session, reply)
            if problems:
                case_ok = False
                failures.append({"id": case["id"], "lang": lang, "turn": t_idx, "problems": problems})
            turns_out.append({"ok": not problems, "problems": problems, "ms": elapsed})

            trace = reply.trace or {}
            calls = trace.get("calls") or []
            call_ms = sum(c.get("ms") or 0 for c in calls)
            turn_ms.append(call_ms or elapsed)
            total_calls += len(calls)
            for c in calls:
                cost = monitor.estimate_cost(c)
                if cost is not None:
                    total_cost += cost
            dropped += len((trace.get("intake") or {}).get("dropped_spans", []))
            dropped += len((trace.get("dispatch") or {}).get("dropped", []))
            rule_fills += len((trace.get("intake") or {}).get("rule_filled", []))
            qa_rows = trace.get("qa")
            for q in (qa_rows if isinstance(qa_rows, list) else [qa_rows] if isinstance(qa_rows, dict) else []):
                if isinstance(q, dict) and q.get("answer") == "fallback":
                    qa_fallbacks += 1
            if (trace.get("writer") or {}).get("fallback"):
                writer_fallbacks += 1

        results.append({"id": case["id"], "lang": lang, "ok": case_ok, "turns": turns_out})
        print(f"  [{label}] {idx}/{len(cases)} {case['id']} -> {'OK' if case_ok else 'FAIL'}", flush=True)

    zh_rows = [r for r in results if r["lang"] == "zh"]
    en_rows = [r for r in results if r["lang"] == "en"]
    all_turns = [t for r in results for t in r["turns"]]
    sorted_ms = sorted(turn_ms) or [0]
    p50 = round(statistics.median(sorted_ms))
    p95 = round(sorted_ms[min(len(sorted_ms) - 1, int(len(sorted_ms) * 0.95))])
    n = max(1, len(results))
    return {
        "label": label,
        "spec": spec,
        "cases_ok": sum(r["ok"] for r in results),
        "cases_total": len(results),
        "zh_ok": sum(r["ok"] for r in zh_rows),
        "zh_total": len(zh_rows),
        "en_ok": sum(r["ok"] for r in en_rows),
        "en_total": len(en_rows),
        "turns_ok": sum(t["ok"] for t in all_turns),
        "turns_total": len(all_turns),
        "calls": total_calls,
        "p50_ms": p50,
        "p95_ms": p95,
        "hallucination_catches": dropped + qa_fallbacks + writer_fallbacks,
        "dropped": dropped,
        "qa_fallbacks": qa_fallbacks,
        "writer_fallbacks": writer_fallbacks,
        "rule_fills": rule_fills,
        "cost_per_1k_usd": round(total_cost / n * 1000, 3),
        "failures": failures,
    }


def render_markdown(rows: list[dict]) -> str:
    lines = [
        "| 模型 | 总通过 | 中文 | 英文 | 单轮通过 | 总调用 | P50 耗时 | P95 耗时 | 编造拦截 | 规则补齐 | 千次成本(USD) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in rows:
        lines.append(
            f"| {r['label']} (`{r['spec']}`) "
            f"| {r['cases_ok']}/{r['cases_total']} "
            f"| {r['zh_ok']}/{r['zh_total']} "
            f"| {r['en_ok']}/{r['en_total']} "
            f"| {r['turns_ok']}/{r['turns_total']} "
            f"| {r['calls']} "
            f"| {r['p50_ms']} ms "
            f"| {r['p95_ms']} ms "
            f"| {r['hallucination_catches']} "
            f"| {r['rule_fills']} "
            f"| ${r['cost_per_1k_usd']:.3f} |"
        )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cases", type=Path, default=CASES)
    parser.add_argument("--models", help="逗号分隔的 提供方[:型号] 列表")
    parser.add_argument("--lang", choices=("all", "zh", "en"), default="all")
    parser.add_argument("--limit", type=int, default=0, help="只跑前 N 题（试跑用）")
    parser.add_argument("--team", choices=("0", "1"), default="1", help="是否开启多 Agent（默认 1）")
    parser.add_argument("--qa-agent", action="store_true", help="开启 Search Agent（COPILOT_QA_AGENT=1）")
    parser.add_argument("--record", action="store_true", default=True, help="录下每次调用以便日后 --replay")
    parser.add_argument("--no-record", dest="record", action="store_false")
    parser.add_argument("--replay", action="store_true", help="零费用回放已录好的 compare-v1 录音")
    parser.add_argument("--dry-run", action="store_true", help="只检查题目与模型连接配置，不发请求")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    os.environ["COPILOT_TEAM"] = args.team
    if args.qa_agent:
        os.environ["COPILOT_QA_AGENT"] = "1"

    cases = [json.loads(line) for line in args.cases.read_text(encoding="utf-8").splitlines() if line.strip()]
    if args.lang != "all":
        cases = [c for c in cases if _case_lang(c) == args.lang]
    if args.limit > 0:
        cases = cases[: args.limit]

    models = parse_models(args.models)
    ollama_host = detect_ollama_host()
    print(f"考题：{args.cases.name}（共 {len(cases)} 题，中文 {sum(_case_lang(c) == 'zh' for c in cases)} / 英文 {sum(_case_lang(c) == 'en' for c in cases)}）")
    print(f"本机 Ollama 地址：{ollama_host}")

    if args.dry_run:
        for label, spec in models:
            prov, rec_path = build_provider(spec, args.cases.stem, record=False, replay=args.replay, ollama_host=ollama_host)
            print(f"  [dry-run] {label} -> {spec} (recording={rec_path.name}, type={type(prov).__name__})")
        return 0

    rows = []
    for label, spec in models:
        print(f"\n>>> 开始评测：{label} ({spec})", flush=True)
        prov, rec_path = build_provider(spec, args.cases.stem, record=args.record, replay=args.replay, ollama_host=ollama_host)
        if args.record and not args.replay:
            print(f"  录音写入：{rec_path}")
        rows.append(evaluate_model(label, spec, cases, prov))

    table = render_markdown(rows)
    print("\n" + table)
    for r in rows:
        if r["failures"]:
            print(f"\n[{r['label']}] 未通过详情（{len(r['failures'])} 项）：")
            for f in r["failures"]:
                print(f"  - {f['id']} ({f['lang']}) 第 {f['turn']} 轮：{'；'.join(f['problems'])}")

    reports = HERE / "reports"
    reports.mkdir(exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%dT%H%M%S")
    out_json = reports / f"{stamp}-compare-models.json"
    out_md = reports / f"{stamp}-compare-models.md"
    out_json.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    out_md.write_text(table + "\n", encoding="utf-8")
    print(f"\n报告已保存：\n  {out_json}\n  {out_md}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
