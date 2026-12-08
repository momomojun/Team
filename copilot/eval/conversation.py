"""多轮对话评测：按 cases/conversation-*.jsonl 用完整的 Copilot（pipeline.Session）一轮轮跑，每一轮都检查。

  python eval/conversation.py                                   # 本机 Ollama
  python eval/conversation.py --record                          # 同上，并录到 recordings/<模型>-conversation-v1.jsonl
  python eval/conversation.py --replay recordings/x.jsonl       # 回放（CI 用）
  python eval/conversation.py --replay ... --gate baseline-conversation.json
  python eval/conversation.py --replay recordings/x.jsonl --fill   # 录音里没有的调用用真模型补录（改了一处提示词时用）

每一轮可以写的期望（都写在 expect 里，没写的不查）：
- status：planned / needs_input / error
- say：回复里都要有的片段；say_any：至少有一个；not_say：都不能有（比如提问时不该重印行程的“第 1 天（”）
- request：当前条件（TripRequest 的子集）；parks_set：公园（不管顺序）
- plan_has / plan_lacks：行程里有 / 没有的景点 id；night：{"1": 住处 id}；empty_days：这几天什么都不排（休息日，12-07）
- fresh：前面的条件和行程都清掉了（“帮我安排一个新的行程”）
- options_include：追问的选项里要有这些（按中文名或英文名认，“优胜美地”“Yosemite”）；options_min：选项至少几个
- has_parks：这一轮之后已经定了公园（不管是哪座，模型推荐的公园每次可能不一样）
- steps_has：回复下面“这一步做了什么”里要有这些角色（dispatcher、search_agent、planner、engine、reviewer……，11-23 加的 steps.py）
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import statistics
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
# 计费总账（nps_copilot/ledger.py）里记成“评测”调用的
os.environ.setdefault("COPILOT_SOURCE", "eval")
# 评测、测试不用本机的 NPS 公告关闭清单（每天会变），结果才能复现
os.environ.setdefault("COPILOT_LIVE", "0")

from nps_copilot import data_version  # noqa: E402
from nps_copilot import steps as steps_module  # noqa: E402
from nps_copilot.pipeline import Session, prompt_hashes  # noqa: E402
from guard import StopEarly, safe_name  # noqa: E402
import tracking  # noqa: E402
from nps_copilot.providers import FaultyProvider, ProviderChain, ProviderError, RecordingProvider, ReplayProvider, from_env, step_models  # noqa: E402
from run import subset  # noqa: E402

REFERENCE = "2026-10-18"
CASES = HERE / "cases" / "conversation-v1.jsonl"


def current_request(session: Session, reply) -> dict:
    """这一轮之后的条件：排出来了就是交给引擎的请求，还在追问就是 Intake 现在记下的"""
    if reply.request:
        return reply.request
    request = session.intake.request()
    return {key: value for key, value in request.items() if value is not None and key != "provenance"}


def plan_ids(result: dict | None) -> list[str]:
    return [stop["id"] for day in (result or {}).get("days", []) for stop in day["stops"]]


def check(expect: dict, session: Session, reply) -> list[str]:
    problems = []
    text = reply.text
    if "status" in expect and reply.status != expect["status"]:
        problems.append(f"status={reply.status}")
    problems += [f"没说“{s}”" for s in expect.get("say", []) if s not in text]
    if expect.get("say_any") and not any(s in text for s in expect["say_any"]):
        problems.append(f"“{'/'.join(expect['say_any'])}”一个都没说")
    problems += [f"不该说“{s}”" for s in expect.get("not_say", []) if s in text]
    request = current_request(session, reply)
    if "request" in expect:
        problems += [f"request.{p}" for p in subset(expect["request"], request)]
    if "parks_set" in expect and sorted(request.get("parks") or []) != sorted(expect["parks_set"]):
        problems.append(f"parks={request.get('parks')}")
    result = reply.result if reply.result is not None else session.last_result
    ids = plan_ids(result)
    problems += [f"行程里没有 {i}" for i in expect.get("plan_has", []) if i not in ids]
    problems += [f"行程里还有 {i}" for i in expect.get("plan_lacks", []) if i in ids]
    days = (result or {}).get("days") or []
    problems += [f"第 {n} 天还排了景点" for n in expect.get("empty_days", [])
                 if n > len(days) or (days[n - 1].get("stops") or [])]
    for night, lodging in expect.get("night", {}).items():
        days = (result or {}).get("days", [])
        actual = (days[int(night) - 1].get("lodging") or {}).get("id") if len(days) >= int(night) else None
        if actual != lodging:
            problems.append(f"第 {night} 晚住 {actual}")
    if expect.get("fresh") and (session.last_result is not None or session.intake.parks.value):
        problems.append("没有清掉前面的条件")
    options = (reply.question or {}).get("options") or []
    labels = {str(value) for option in options for value in (option.get("zh"), option.get("en"), option.get("label")) if value}
    problems += [f"选项里没有“{name}”" for name in expect.get("options_include", []) if name not in labels]
    if "options_min" in expect and len(options) < expect["options_min"]:
        problems.append(f"选项只有 {len(options)} 个")
    if expect.get("has_parks") and not request.get("parks"):
        problems.append("还没定公园")
    if expect.get("steps_has"):
        who = {step["who"] for step in steps_module.steps(reply.trace or {}, session.zh)}
        problems += [f"“这一步做了什么”里没有 {name}" for name in expect["steps_has"] if name not in who]
    return problems


def run_case(case: dict, provider) -> dict:
    session = Session(provider, case.get("reference", REFERENCE), log=False)
    turns, ok = [], True
    for step in case["turns"]:
        start = time.perf_counter()
        try:
            reply = session.send(step["user"])
        except ProviderError as error:
            turns.append({"user": step["user"], "ok": False, "problems": [f"模型调用失败：{error}"]})
            ok = False
            break
        problems = check(step.get("expect", {}), session, reply)
        ok = ok and not problems
        turns.append({"user": step["user"], "ok": not problems, "problems": problems, "status": reply.status,
                      "latency_ms": round((time.perf_counter() - start) * 1000), "reply": reply.text[:600],
                      "dispatch": reply.trace.get("dispatch")})
    return {"id": case["id"], "ok": ok, "turns": turns}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cases", type=Path, default=CASES)
    parser.add_argument("--replay", type=Path)
    parser.add_argument("--record", action="store_true")
    parser.add_argument("--fill", action="store_true", help="和 --replay 一起用：录音里没有的调用用真模型补录进同一个文件，别的照旧回放")
    parser.add_argument("--gate", type=Path)
    parser.add_argument("--only", help="只跑这几个（逗号分隔的 id 前缀）")
    # 混沌测试（GOALS P37）：回放时让这么大比例的模型调用随机失败（超时、额度用完、服务忙、乱码轮着来，固定种子），
    # 看整套系统还剩几成；加 --chaos-backup 时失败的那次换一个“备用模型”（同一份录音），看换模型能不能补回来
    parser.add_argument("--chaos", type=float, default=0.0, help="让多大比例的模型调用失败（0–1，要 --replay）")
    parser.add_argument("--chaos-backup", action="store_true", help="失败的调用换备用模型（同一份录音）")
    parser.add_argument("--chaos-seed", type=int, default=7)
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    cases = [json.loads(line) for line in args.cases.read_text(encoding="utf-8").splitlines() if line.strip()]
    if args.only:
        cases = [case for case in cases if any(case["id"].startswith(prefix) for prefix in args.only.split(","))]
    faulty = None
    if args.replay:
        fallback = RecordingProvider(StopEarly(from_env()), args.replay) if args.fill else None
        provider, label = ReplayProvider(args.replay, fallback=fallback), f"replay:{args.replay.stem}" + ("+fill" if args.fill else "")
        if args.chaos > 0:
            faulty = FaultyProvider(provider, args.chaos, args.chaos_seed)
            provider = ProviderChain([faulty, provider]) if args.chaos_backup else faulty
            label += f"+chaos{args.chaos:g}" + ("+backup" if args.chaos_backup else "")
    else:
        provider = StopEarly(step_models(from_env()))  # 默认本机 Ollama；COPILOT_PROVIDER / COPILOT_STEP_MODELS 换商业 API 或分步路由
        label = provider.model
        if os.environ.get("COPILOT_STEP_MODELS"):
            label = f"{label}+routed"
        if args.record:
            suffix = args.cases.stem.replace("conversation", "conversation")
            path = HERE / "recordings" / f"{safe_name(provider.model)}-{suffix}.jsonl"
            path.unlink(missing_ok=True)
            provider = RecordingProvider(provider, path)
    results = [run_case(case, provider) for case in cases]
    passed = sum(r["ok"] for r in results)
    turns = [t for r in results for t in r["turns"]]
    turn_ok = sum(t["ok"] for t in turns)
    # 模型调用失败的那一轮没有耗时
    latencies = [t["latency_ms"] for t in turns if "latency_ms" in t] or [0]
    for r in results:
        if not r["ok"]:
            for i, t in enumerate(r["turns"], 1):
                if not t["ok"]:
                    print(f"  ✗ {r['id']} 第 {i} 轮「{t['user'][:30]}」：{'；'.join(t['problems'])}")
    print(f"{label}  {passed}/{len(results)} 组对话全对，{turn_ok}/{len(turns)} 轮符合预期，每轮中位 {statistics.median(latencies) if latencies else 0} ms")
    if faulty is not None:
        crashed = sum(1 for t in turns if any("模型调用失败" in p for p in t.get("problems", [])))
        print(f"  混沌测试：注入故障 {len(faulty.failures)} 次（{', '.join(f'{k} {faulty.failures.count(k)}' for k in sorted(set(faulty.failures)))}），整轮报错 {crashed} 轮")
    reports = HERE / "reports"
    reports.mkdir(exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%dT%H%M%S")
    report = reports / f"{stamp}-conversation-{label.replace(':', '_').replace('/', '_')}.json"
    report.write_text(json.dumps({"label": label, "prompts": prompt_hashes(), "data": data_version.current(), "cases": passed, "turns": turn_ok,
                                  "total_cases": len(results), "total_turns": len(turns), "results": results},
                                 ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"报告：{report}")
    tracking.log(
        "多轮对话（conversation）",
        f"{Path(args.cases).stem} · {label}",
        {"cases_file": Path(args.cases).name, "model": label, "mode": "replay" if args.replay else "live", "chaos": args.chaos,
         **tracking.prompt_params(prompt_hashes())},
        {"cases_passed": passed, "cases": len(results), "turns_passed": turn_ok, "turns": len(turns),
         "turn_rate": turn_ok / max(1, len(turns)), "median_turn_ms": statistics.median(latencies) if latencies else 0},
        report,
    )
    if args.gate:
        baseline = json.loads(args.gate.read_text(encoding="utf-8"))
        if turn_ok < baseline["turns"] or passed < baseline["cases"]:
            print(f"门禁没过：{passed} 组 / {turn_ok} 轮，基线 {baseline['cases']} 组 / {baseline['turns']} 轮")
            return 1
        print(f"门禁通过：{passed} 组 / {turn_ok} 轮 ≥ 基线 {baseline['cases']} 组 / {baseline['turns']} 轮")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
