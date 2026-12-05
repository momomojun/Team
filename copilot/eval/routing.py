"""模型路由（COPILOT_STEP_MODELS）成本-质量-延迟三维对照实验（GOALS P12 / FinOps）：

比较“全量单一模型”与“分层路由（简单步骤如 dispatch/intake 用小模型或轻量模型，
复杂多 agent 规划/审查如 team_plan/team_review/qa 用强模型）”在 soft-v1（30 题）上的表现：
- 准确率：整题通过数（/30）与软要求检查通过数（/34）
- 延迟：单题 P50 / P95 延迟（优先取录音里模型真实耗时，回放时统计模型累计耗时）
- 成本（FinOps）：按 monitor.estimate_cost 折算（付费档标价、本机按 250W 电费），输出每次行程与每千次行程花费

用法：
  python eval/routing.py                         # 回放已录好的全量基线 + 分层路由对比
  python eval/routing.py --record-routed         # 用 COPILOT_STEP_MODELS 实跑并录音再对比
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
os.environ.setdefault("COPILOT_SOURCE", "eval")
os.environ.setdefault("COPILOT_LIVE", "0")
os.environ["COPILOT_TEAM"] = "1"

import soft  # noqa: E402
from nps_copilot import monitor  # noqa: E402
from nps_copilot.providers import RecordingProvider, ReplayProvider, StepRouter, from_env, step_models  # noqa: E402


def _index_recording(path: Path) -> dict[str, dict]:
    records: dict[str, dict] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rec = json.loads(line)
            records[rec["key"]] = rec
    return records


def _call_stats(cases: list[dict], provider) -> tuple[list[dict], list[dict], list[float], float]:
    """跑完一组评测并按真实调用记录统计耗时与 FinOps 成本"""
    from nps_copilot.pipeline import Session

    runs, calls_all, case_model_ms = [], [], []
    total_cost = 0.0
    for case in cases:
        session = Session(provider, case.get("reference", soft.REFERENCE), log=False)
        reply, calls, answers, start = None, [], [], 0.0
        for step in case["turns"]:
            message = step["user"]
            for _ in range(soft.MAX_FOLLOWUPS + 1):
                reply = session.send(message)
                turn_calls = reply.trace.get("calls") or []
                calls_all.extend(turn_calls)
                calls.extend(c.get("task") for c in turn_calls)
                start += sum(c.get("ms") or 0 for c in turn_calls)
                for call in turn_calls:
                    cost = monitor.estimate_cost(call)
                    if cost is not None:
                        total_cost += cost
                message = soft.answer_followup(reply.question, session.zh) if reply.status == "needs_input" else None
                if message is None or len(answers) >= soft.MAX_FOLLOWUPS:
                    break
                answers.append(message)
        case_model_ms.append(start)
        trace = reply.trace
        runs.append({
            "id": case["id"], "status": reply.status, "text": reply.text, "result": reply.result or session.last_result,
            "calls": calls, "answers": answers, "latency_ms": round(start),
            "team_plan": (trace.get("team_plan") or {}).get("wishes"),
            "raw_wishes": len(((trace.get("team_plan") or {}).get("output") or {}).get("wishes") or []),
            "team": {k: v for k, v in (trace.get("team") or {}).items() if k != "rounds"},
            "rounds": len([r for r in (trace.get("team") or {}).get("rounds", []) if "review" in r]),
            "prefs": (reply.request or {}).get("prefs"),
        })
    return runs, calls_all, case_model_ms, total_cost


def evaluate_config(name: str, cases: list[dict], provider) -> dict:
    runs, calls, model_ms, total_cost = _call_stats(cases, provider)
    graded = soft.grade([{"id": run["id"], "result": run["result"], "checks": case["expect"].get("checks", [])}
                         for case, run in zip(cases, runs)])
    scored = [soft.score(case, run, graded[case["id"]]) for case, run in zip(cases, runs)]
    checks = [item for row in scored for item in row["checks"]]
    sorted_ms = sorted(model_ms)
    p50 = round(statistics.median(sorted_ms)) if sorted_ms else 0
    p95 = round(sorted_ms[min(len(sorted_ms) - 1, int(len(sorted_ms) * 0.95))]) if sorted_ms else 0
    by_model: dict[str, int] = {}
    for c in calls:
        m = c.get("model") or "?"
        by_model[m] = by_model.get(m, 0) + 1
    n = max(1, len(cases))
    return {
        "name": name,
        "cases_passed": sum(row["ok"] for row in scored),
        "cases_total": len(scored),
        "checks_passed": sum(item["ok"] for item in checks),
        "checks_total": len(checks),
        "p50_model_ms": p50,
        "p95_model_ms": p95,
        "total_calls": len(calls),
        "models": by_model,
        "total_cost_usd": round(total_cost, 6),
        "cost_per_1k_trips_usd": round(total_cost / n * 1000, 3),
    }


def routed_replay(light_path: Path, strong_path: Path, light_steps: tuple[str, ...] = ("dispatch", "intake"),
                  fill_provider=None, record_to: Path | None = None) -> StepRouter:
    """用已有录音组装分层路由（轻量步骤走 light，规划/审查/问答走 strong；缺失键可按需补录）"""
    strong_fb = RecordingProvider(fill_provider, record_to or strong_path) if fill_provider else None
    light_fb = RecordingProvider(fill_provider, record_to or light_path) if fill_provider else None
    strong = ReplayProvider(strong_path, fallback=strong_fb)
    light = ReplayProvider(light_path, fallback=light_fb)
    return StepRouter(default=strong, steps={step: light for step in light_steps})


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cases", type=Path, default=soft.CASES)
    parser.add_argument("--record-routed", action="store_true",
                        help="用真实模型按 COPILOT_STEP_MODELS 补录路由组合中缺失的调用并写入 recordings/")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    cases = [json.loads(line) for line in args.cases.read_text(encoding="utf-8").splitlines() if line.strip()]
    rec_dir = HERE / "recordings"
    p4b = rec_dir / "qwen3.5_4b-q4_K_M-soft-v1.jsonl"
    p35b = rec_dir / "qwen3.5_35b-a3b-q4_K_M-soft-v1.jsonl"
    pgemini = rec_dir / "gemini-3.5-flash-lite-soft-v1.jsonl"
    pds = rec_dir / "deepseek-flash-soft-v1.jsonl"
    prouted = rec_dir / "routed-4b_intake-gemini_team-soft-v1.jsonl"

    configs: list[tuple[str, object]] = [
        ("全量本机 4B (qwen3.5:4b)", ReplayProvider(p4b)),
        ("全量本机强模型 (qwen3.5:35b-a3b)", ReplayProvider(p35b)),
        ("全量云端 Gemini (gemini-3.5-flash-lite)", ReplayProvider(pgemini)),
        ("全量云端 DeepSeek (deepseek-flash)", ReplayProvider(pds)),
        (
            "本云混合路由 A：dispatch/intake=4B，team_plan/team_review/qa=Gemini",
            routed_replay(p4b, pgemini, ("dispatch", "intake")),
        ),
        (
            "全本机分层路由 B：dispatch/intake=4B，team_plan/team_review/qa=35B-A3B",
            routed_replay(p4b, p35b, ("dispatch", "intake")),
        ),
        (
            "混合分层路由 C：dispatch/intake=Gemini，team_plan/team_review/qa=35B-A3B",
            routed_replay(pgemini, p35b, ("dispatch", "intake")),
        ),
        (
            "纯云端路由 D（Modal 可上线）：dispatch/intake=DeepSeek，team_plan/review/qa=Gemini",
            routed_replay(pds, pgemini, ("dispatch", "intake")),
        ),
        (
            "纯云端路由 E（Modal 可上线）：dispatch/intake=Gemini，team_plan/review/qa=DeepSeek",
            routed_replay(pgemini, pds, ("dispatch", "intake")),
        ),
    ]

    if args.record_routed:
        fill = step_models(from_env())
        configs.append((
            "实时补录路由：COPILOT_STEP_MODELS",
            routed_replay(p4b, pgemini, ("dispatch", "intake"), fill_provider=fill, record_to=prouted),
        ))

    rows = [evaluate_config(name, cases, provider) for name, provider in configs]
    print("| 路由策略 | 全对题数 | 软要求检查 | P50 模型耗时 | P95 模型耗时 | 总调用 | 每千次行程成本（USD） |")
    print("|---|---:|---:|---:|---:|---:|---:|")
    for r in rows:
        print(f"| {r['name']} | {r['cases_passed']}/{r['cases_total']} | {r['checks_passed']}/{r['checks_total']} | "
              f"{r['p50_model_ms']} ms | {r['p95_model_ms']} ms | {r['total_calls']} | ${r['cost_per_1k_trips_usd']:.3f} |")

    reports = HERE / "reports"
    reports.mkdir(exist_ok=True)
    out = reports / f"{dt.datetime.now().strftime('%Y%m%dT%H%M%S')}-routing.json"
    out.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n报告：{out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
