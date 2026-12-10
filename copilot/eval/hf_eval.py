"""在集群上用 Transformers + PEFT 跑四套单句理解（Intake）评测：原版 Qwen4 和微调版，同一次加载、同样的推理设置。
不经 Ollama、不合并 LoRA、不转 GGUF、不调行程引擎（不加 --plan，所以不要 Node）。

  python eval/hf_eval.py --adapter /scratch/.../runs/qwen4-intake-v2/adapter          # 原版 + 微调版，四套
  python eval/hf_eval.py --adapter ... --suites intake-v1 --limit 3                    # 试跑
  python eval/hf_eval.py --modes base                                                  # 只跑原版

- 打分用 Jun 的 eval/run.py（PR #156 用的同一个脚本、同样的题），只把它取模型的 from_env 换成本地模型，判分代码没动。
- 原版那一遍用 PeftModel.disable_adapter() 关掉 LoRA：同一份权重、分词器、模板、解码设置，差别只有 LoRA。
- 每套报两个分：全部题目，和去掉“含 V2 训练数据里原样出现的短语”的题目（eval/leaked-phrases-v2.json，选项 B）。

和 Ollama 跑法的不同（原版、微调版一样，所以两者可比；和 RESULTS.md 里 Ollama 的分数不能直接比）：
bf16 全精度（不是 Q4_K_M）；贪心解码（相当于温度 0），最多 512 个新 token；不按 JSON Schema 约束解码，写坏的 JSON 按 Jun 的代码记成调用失败；
提示词用训练时同一个 tokenizer-compat 模板（enable_thinking=False）。
"""
from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import json
import os
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
COPILOT = HERE.parent
sys.path.insert(0, str(COPILOT))
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(COPILOT / "train"))
os.environ.setdefault("COPILOT_SOURCE", "eval")
os.environ.setdefault("COPILOT_LIVE", "0")

from nps_copilot.providers import Completion, ProviderError, _json_text  # noqa: E402
from nps_copilot.text import normalize  # noqa: E402

CASES = HERE / "cases"
SUITES = ("intake-v1", "holdout-v1", "holdout-v2", "regional-v1")
# 多轮长对话：走完整的 Copilot（调度员、Intake、回答问题、规划 agent、行程引擎），要 Node 24 跑行程引擎
CONV_SUITES = {"hard-v3": CASES / "conversation-hard-v3.jsonl", "compare-v1": CASES / "compare-v1.jsonl"}
ALL_SUITES = SUITES + tuple(CONV_SUITES)
LEAKED = HERE / "leaked-phrases-v2.json"
MAX_NEW = 512
# 和 Jun 的 OllamaProvider 一样：num_predict 512，写说明（writer）1536
MAX_NEW_BY_TASK = {"writer": 1536}
STAGES = ("dispatch", "intake", "qa", "writer", "team_plan", "team_review", "agent", "alerts")
# --replay-jun（CPU 预检）：回放 Jun 12-08 用 Ollama Qwen4 录的音，分数必须和他的一模一样
JUN_RECORDINGS = {"intake-v1": "qwen4_35b-a3b-q4_K_M.jsonl", "holdout-v1": "qwen4_35b-a3b-q4_K_M-holdout-v1.jsonl",
                  "holdout-v2": "qwen4_35b-a3b-q4_K_M-holdout-v2.jsonl", "regional-v1": "qwen4_35b-a3b-q4_K_M-regional-v1.jsonl",
                  "hard-v3": "qwen4_35b-a3b-q4_K_M-conversation-hard-v3.jsonl", "compare-v1": "qwen4_35b-a3b-q4_K_M-compare-v1.jsonl"}
JUN_EXPECTED = {"intake-v1": (24, 25), "holdout-v1": (38, 40), "holdout-v2": (68, 70), "regional-v1": (16, 17),
                "hard-v3": (3, 10, 34, 50), "compare-v1": (28, 30, 49, 51)}


def write_profile(prof, index: int, task: str, why: str) -> None:
    """torch.profiler 的结果：算子按 CPU 自身耗时、按 GPU 耗时，按 Python 调用位置分组，以及 Python 函数本身（卡在纯 Python 里时算子表看不出来）"""
    out = PROFILE["dir"] / f"profile-call{index:03d}-{task}-{why}.txt"
    parts = [f"call {index} task {task} ({why})"]

    def add(title, make, sort_keys, rows):
        for key in sort_keys:  # 新版 torch 叫 self_device_time_total，旧版叫 self_cuda_time_total
            try:
                parts.extend([f"== {title}（sort_by={key}）==", make().table(sort_by=key, row_limit=rows)])
                return
            except (KeyError, AttributeError, TypeError, ValueError) as error:
                last = error
        parts.append(f"== {title}：生成失败 {last!r}")

    add("算子，按 CPU 自身耗时", lambda: prof.key_averages(), ["self_cpu_time_total"], 40)
    add("算子，按 GPU 耗时", lambda: prof.key_averages(), ["self_device_time_total", "self_cuda_time_total"], 25)
    add("按调用位置（Python 栈前 8 层）", lambda: prof.key_averages(group_by_stack_n=8), ["self_cpu_time_total"], 30)
    # Python 函数（with_stack 录下来的 “文件.py(行): 函数” 事件）：自己汇总，不依赖哪一版 torch 有 include_python_functions
    totals: dict = {}
    for evt in prof.events():
        if ".py(" in evt.name or getattr(evt, "is_python_function", False):
            row = totals.setdefault(evt.name, [0, 0.0, 0.0])
            row[0] += 1
            row[1] += evt.cpu_time_total / 1000
            row[2] += getattr(evt, "self_cpu_time_total", 0) / 1000
    top = sorted(totals.items(), key=lambda kv: -kv[1][2])[:60]
    parts.append("== Python 函数，按自身 CPU 耗时（ms，含子调用的总耗时在第二列）==\n" + "\n".join(
        f"{self_ms:10.1f} {total_ms:10.1f} {count:7d}  {name}" for name, (count, total_ms, self_ms) in top))
    out.write_text("\n\n".join(parts) + "\n", encoding="utf-8")
    print(f"PROFILE 写好了：{out}", flush=True)


def triton_cache_entries() -> int:
    """Triton 编译缓存里有几项：一次调用前后变多，说明这次调用里编译了新的内核（证据，不靠猜）"""
    root = Path(os.environ.get("TRITON_CACHE_DIR") or Path.home() / ".triton" / "cache")
    try:
        return sum(1 for _ in os.scandir(root))
    except OSError:
        return -1


class StackSampler:
    """诊断用（--stack-sample N）：后台线程每 N 秒记一次主线程的 Python 调用栈，带时间戳和当时在第几次模型调用里。
    只读、不改解码；卡住时 CPU 在哪个函数里，看这里"""

    def __init__(self, path: Path, every: float):
        import threading

        self.path, self.every, self.main = path, every, threading.main_thread().ident
        self.current = None  # (调用序号, 步骤)，不在生成时是 None
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self.thread.start()
        return self

    def _run(self):
        import traceback

        with self.path.open("a", encoding="utf-8") as fh:
            while not self.stop.wait(self.every):
                frame = sys._current_frames().get(self.main)
                stack = traceback.extract_stack(frame) if frame else []
                fh.write(json.dumps({"t": dt.datetime.now().strftime("%H:%M:%S.%f")[:-3], "call": self.current,
                                     "stack": [f"{Path(f.filename).name}:{f.lineno} {f.name}" for f in stack[-25:]]},
                                    ensure_ascii=False) + "\n")
                fh.flush()


SAMPLER: "StackSampler | None" = None
PROFILE: dict = {"what": set(), "done": set(), "dir": None}


class TokenClock:
    """只记时间、不改解码的 streamer：generate 第一次交来的是提示词，之后每次一个新 token。
    用来分开“读提示词（prefill）”和“逐个生成（decode）”各花了多久"""

    def __init__(self):
        self.times = []

    def put(self, value):
        self.times.append(time.perf_counter())

    def end(self):
        pass


@dataclass
class HFProvider:
    """Copilot 的 Provider 接口（complete_json）接到本地 Transformers 模型上"""
    model_obj: object
    tokenizer: object
    label: str
    adapter_on: bool
    name: str = "hf"
    calls: list = field(default_factory=list)
    replay: object = None  # --replay-jun：不用 GPU，回放 Jun 的录音（同一套记录和打分）
    tag: tuple = ()        # (题目 id, 第几轮)：多轮对话按轮比较各步骤的输出
    last_end: float = 0.0  # 上一次调用结束的时刻：两次调用之间的时间花在管线（检索、行程引擎、规则）上

    @property
    def model(self) -> str:
        return self.label

    def complete_json(self, task: str, system: str, user: str, schema: dict) -> Completion:
        if self.replay is not None:
            return self._replayed(task, system, user, schema)
        import torch

        limit = MAX_NEW_BY_TASK.get(task, MAX_NEW)
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        # 和训练时 train_lora.encode() 拼提示词的方式一模一样
        prompt = self.tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
        inputs = self.tokenizer(prompt, add_special_tokens=False, return_tensors="pt").to("cuda:0")
        stop = sorted({self.tokenizer.eos_token_id, self.tokenizer.convert_tokens_to_ids("<|endoftext|>")} - {None})
        adapter = contextlib.nullcontext() if self.adapter_on or not hasattr(self.model_obj, "disable_adapter") \
            else self.model_obj.disable_adapter()
        clock, triton_before = TokenClock(), triton_cache_entries()
        index = len(self.calls) + 1
        # --profile-calls：first = 整个进程的第一次调用；其他写步骤名 = 这个步骤的第一次调用。每种只录一次
        want = next((w for w in ("first", task) if w in PROFILE["what"] and w not in PROFILE["done"]
                     and (w != "first" or index == 1)), None)
        profiler = contextlib.nullcontext()
        if want:
            PROFILE["done"].add(want)
            from torch.profiler import ProfilerActivity, profile
            profiler = profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA], with_stack=True, record_shapes=False)
        if SAMPLER:
            SAMPLER.current = [index, task]
        start, cpu_start = time.perf_counter(), time.process_time()
        gap_ms = round((start - self.last_end) * 1000) if self.last_end else None
        started_at = dt.datetime.now().strftime("%H:%M:%S.%f")[:-3]
        with profiler as prof, torch.inference_mode(), adapter:
            output = self.model_obj.generate(**inputs, do_sample=False, max_new_tokens=limit, eos_token_id=stop,
                                             pad_token_id=self.tokenizer.pad_token_id, use_cache=True, streamer=clock)
        end = time.perf_counter()
        if SAMPLER:
            SAMPLER.current = None
        if want:
            write_profile(prof, index, task, want)
        self.last_end = end
        latency = round((end - start) * 1000)
        new = output[0, inputs["input_ids"].shape[1]:]
        text = self.tokenizer.decode(new, skip_special_tokens=True)
        # clock.times[0]：提示词交进来；[1]：第一个新 token 出来（prefill 结束）；之后每个 token 一次
        prefill_ms = round((clock.times[1] - start) * 1000) if len(clock.times) > 1 else None
        decode_s = (clock.times[-1] - clock.times[1]) if len(clock.times) > 2 else 0.0
        row = {"task": task, "tag": list(self.tag), "prompt_tokens": int(inputs["input_ids"].shape[1]),
               "new_tokens": int(new.shape[0]), "latency_ms": latency, "hit_max": int(new.shape[0]) >= limit, "json_ok": True,
               "prefill_ms": prefill_ms, "decode_tok_per_s": round((len(clock.times) - 2) / decode_s, 2) if decode_s else None,
               "tok_per_s": round(int(new.shape[0]) / max(end - start, 1e-6), 2),
               "cpu_s": round(time.process_time() - cpu_start, 2), "gap_before_ms": gap_ms,
               "triton_new_entries": triton_cache_entries() - triton_before if triton_before >= 0 else None,
               "call": index, "started_at": started_at, "profiled": bool(want)}
        self.calls.append(row)
        print("CALL " + json.dumps({k: row[k] for k in ("call", "started_at", "task", "tag", "prompt_tokens", "new_tokens",
                                                         "latency_ms", "prefill_ms", "decode_tok_per_s", "tok_per_s", "cpu_s",
                                                         "gap_before_ms", "triton_new_entries", "hit_max", "profiled")},
                                   ensure_ascii=False), flush=True)
        try:
            data = _json_text(text)
        except ProviderError:
            row["json_ok"] = False
            row["output"] = text[:300]
            raise
        row["output"] = data
        return Completion(data=data, model=self.label, latency_ms=latency, raw=text, meta=row)

    def _replayed(self, task: str, system: str, user: str, schema: dict) -> Completion:
        row = {"task": task, "tag": list(self.tag), "latency_ms": 0, "new_tokens": 0, "hit_max": False, "json_ok": True}
        self.calls.append(row)
        try:
            done = self.replay.complete_json(task, system, user, schema)
        except ProviderError:
            row["json_ok"] = False
            raise
        row["output"] = done.data
        return done


def for_inference(model):
    """训练完的模型（train_lora.py --eval-after）和单独加载的模型都走这里：关梯度检查点、开 KV cache、eval()（关 dropout）"""
    if getattr(model, "is_gradient_checkpointing", False):
        model.gradient_checkpointing_disable()
    for config in (model.config, getattr(model.config, "text_config", None)):
        if config is not None:
            config.use_cache = True
    model.eval()
    return model


def load(args):
    import train_lora  # 和训练同一套加载：bf16、整个放进 cuda:0、tokenizer-compat

    ns = SimpleNamespace(model=args.model, load_4bit=False, tokenizer=args.tokenizer)
    tokenizer = train_lora.tokenizer_of(ns)
    model = train_lora.load_model(ns)
    if args.adapter:
        from peft import PeftModel

        model = PeftModel.from_pretrained(model, args.adapter)
    for_inference(model)
    print(json.dumps({"stage": "eval_loaded", "adapter": args.adapter, **train_lora.gpu_memory()}, ensure_ascii=False), flush=True)
    return model, tokenizer


def leaked_phrases() -> list[str]:
    data = json.loads(LEAKED.read_text(encoding="utf-8"))
    return [normalize(item["phrase"]).lower().strip(" ，,。.!?！？") for item in data["phrases"]]


def affected_ids(cases: list[dict], phrases: list[str]) -> dict[str, list[str]]:
    """题目 id → 它的用户原话里出现的泄漏短语（只列有的）"""
    out = {}
    for case in cases:
        texts = [normalize(turn["user"]).lower() for turn in case.get("turns", []) if isinstance(turn.get("user"), str)]
        hits = sorted({p for p in phrases if any(p in text for text in texts)})
        if hits:
            out[case["id"]] = hits
    return out


def run_suite(suite: str, provider, out: Path, limit: int, phrases: list[str]) -> dict:
    """调 Jun 的 eval/run.py 的 main()（不加 --plan），把它取模型的 from_env 换成 provider；按它写的报告算两种分"""
    import run as single

    cases_path = CASES / f"{suite}.jsonl"
    cases = [json.loads(line) for line in cases_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    if limit:
        cases = cases[:limit]
        cases_path = out / "cases" / f"{suite}.jsonl"
        cases_path.parent.mkdir(parents=True, exist_ok=True)
        cases_path.write_text("".join(json.dumps(c, ensure_ascii=False) + "\n" for c in cases), encoding="utf-8")
    reports = out / "reports" / provider.label / suite
    reports.mkdir(parents=True, exist_ok=True)
    first = len(provider.calls)
    started = time.time()
    saved_env, saved_argv = dict(os.environ), list(sys.argv)
    try:
        single.from_env = lambda: provider
        # 只有完整的真模型评测才录音：回放（--replay-jun）和 --limit 试跑会用同一个文件名，把真录音盖掉（12-09 碰到过）
        record = ["--record"] if provider.replay is None and not limit else []
        sys.argv = ["run.py", "--cases", str(cases_path), *record, "--out", str(reports)]
        code = single.main()
    finally:
        os.environ.clear()
        os.environ.update(saved_env)
        sys.argv = saved_argv
    report = max(reports.glob("*.json"), key=lambda p: p.stat().st_mtime)
    data = json.loads(report.read_text(encoding="utf-8"))
    ok = {r["id"]: bool(r["ok"]) for r in data["results"]}
    affected = affected_ids(cases, phrases)
    clean = [cid for cid in ok if cid not in affected]
    calls = provider.calls[first:]
    latencies = sorted(c["latency_ms"] for c in calls) or [0]
    return {
        "all": {"passed": sum(ok.values()), "cases": len(ok)},
        "without_affected": {"passed": sum(ok[c] for c in clean), "cases": len(clean)},
        "affected": {"passed": sum(ok[c] for c in affected if c in ok), "cases": len(affected), "ids": affected},
        "failed_ids": sorted(c for c, v in ok.items() if not v),
        "run_py_summary": data["summary"], "exit_code": code, "seconds": round(time.time() - started),
        "model_calls": len(calls), "json_failures": sum(not c["json_ok"] for c in calls),
        "hit_max_tokens": sum(c["hit_max"] for c in calls), "call_p50_ms": latencies[len(latencies) // 2],
        "report": str(report),
    }


def check_planner() -> dict:
    """多轮对话要用 Jun 的行程引擎（Node 24 直接跑 TypeScript）。缺文件时管线不报错、只是分数悄悄变低，所以加载模型前先查"""
    import shutil
    import subprocess

    root = COPILOT.parent
    node = shutil.which("node")
    if not node:
        raise SystemExit("找不到 node：多轮对话要 Node 24（集群上是 $WORK/node/current/bin）")
    version = subprocess.run([node, "-v"], capture_output=True, text=True).stdout.strip()
    if int(version.lstrip("v").split(".")[0]) < 24:
        raise SystemExit(f"node 是 {version}，行程引擎要 24 以上")
    need = ["scripts/plan-trip.mjs", "scripts/lookup.mjs", "scripts/soft-check.mjs", "tests/register.mjs", "tests/resolve.mjs",
            "src/lib/copilot/plan-tool.ts", "src/data", "package.json"]
    missing = [n for n in need if not (root / n).exists()]
    if missing:
        raise SystemExit(f"{root} 里少了行程引擎要的文件：{missing}")
    return {"node": node, "version": version, "root": str(root)}


@contextlib.contextmanager
def turn_tags(provider, case_ids: list[str], executed: list):
    """给每次模型调用记上（题目 id, 第几轮）：包住 Session 的建立和 send，不改 Jun 的评测代码"""
    from nps_copilot.pipeline import Session

    original_init, original_send = Session.__init__, Session.send
    state = {"case": -1, "turn": 0}

    def init(self, *a, **k):
        state["case"] += 1
        state["turn"] = 0
        original_init(self, *a, **k)

    def send(self, message, *a, **k):
        state["turn"] += 1
        cid = case_ids[state["case"]] if state["case"] < len(case_ids) else f"?{state['case']}"
        provider.tag = (cid, state["turn"])
        executed.append(provider.tag)
        return original_send(self, message, *a, **k)

    Session.__init__, Session.send = init, send
    try:
        yield state
    finally:
        Session.__init__, Session.send = original_init, original_send
        provider.tag = ()


def run_conversation_suite(suite: str, provider, out: Path, limit: int, phrases: list[str]) -> dict:
    """hard-v3 用 Jun 的 conversation.run_case + check，compare-v1 用他的 compare_models.evaluate_model：打分代码一行没改"""
    import compare_models
    import conversation
    from guard import StopEarly

    cases = [json.loads(line) for line in CONV_SUITES[suite].read_text(encoding="utf-8").splitlines() if line.strip()]
    if limit:
        cases = cases[:limit]
    ids = [c["id"] for c in cases]
    first, executed, started = len(provider.calls), [], time.time()
    saved_env = dict(os.environ)
    os.environ["COPILOT_TEAM"] = "1"  # compare_models.main() 默认 --team 1；hard-v3 也是默认开
    wrapped = StopEarly(provider)  # Jun 两个脚本里都包了 StopEarly
    try:
        with turn_tags(provider, ids, executed) as state:
            if suite == "hard-v3":
                results = [conversation.run_case(case, wrapped) for case in cases]
                jun = {"cases_ok": sum(r["ok"] for r in results), "cases_total": len(results),
                       "turns_ok": sum(t["ok"] for r in results for t in r["turns"]),
                       "turns_total": sum(len(r["turns"]) for r in results)}
                turn_ok = {f"{r['id']}#{i}": t["ok"] for r in results for i, t in enumerate(r["turns"], 1)}
                problems = {f"{r['id']}#{i}": t["problems"] for r in results for i, t in enumerate(r["turns"], 1) if t["problems"]}
                case_ok = {r["id"]: r["ok"] for r in results}
            else:
                jun = compare_models.evaluate_model(provider.label, f"hf:{provider.label}", cases, wrapped)
                failed = {f"{f['id']}#{f['turn']}": f["problems"] for f in jun["failures"]}
                turn_ok = {f"{cid}#{t}": f"{cid}#{t}" not in failed for cid, t in executed}
                problems = failed
                case_ok = {cid: not any(k.startswith(f"{cid}#") for k in failed) for cid in ids}
                if len(turn_ok) != jun["turns_total"] or sum(turn_ok.values()) != jun["turns_ok"]:
                    raise RuntimeError(f"逐轮结果和 compare_models 的总数对不上：{len(turn_ok)}/{jun['turns_total']}")
            if state["case"] + 1 != len(cases):
                raise RuntimeError(f"Session 建了 {state['case'] + 1} 次，题目 {len(cases)} 道：逐轮标记不可靠")
    finally:
        os.environ.clear()
        os.environ.update(saved_env)
    affected = affected_ids(cases, phrases)
    # 长对话里一个短语只在某一轮出现：整组去掉会把 hard-v3 去得只剩 1 组，所以另外按轮去掉含泄漏短语的那几轮
    affected_turns = {}
    for case in cases:
        for i, turn in enumerate(case.get("turns", []), 1):
            text = normalize(turn["user"]).lower() if isinstance(turn.get("user"), str) else ""
            if hits := sorted({ph for ph in phrases if ph in text}):
                affected_turns[f"{case['id']}#{i}"] = hits
    clean_turns = {k: v for k, v in turn_ok.items() if k not in affected_turns}

    def score(keep) -> dict:
        turns = {k: v for k, v in turn_ok.items() if keep(k.split("#")[0])}
        cases_kept = [cid for cid in ids if keep(cid)]
        return {"cases_passed": sum(case_ok[c] for c in cases_kept), "cases": len(cases_kept),
                "turns_passed": sum(turns.values()), "turns": len(turns)}

    calls = provider.calls[first:]
    by_stage = {}
    for stage in sorted({c["task"] for c in calls}):
        rows = [c for c in calls if c["task"] == stage]
        lat = sorted(c["latency_ms"] for c in rows)
        by_stage[stage] = {"calls": len(rows), "json_failures": sum(not c["json_ok"] for c in rows),
                           "hit_max_tokens": sum(c["hit_max"] for c in rows), "p50_ms": lat[len(lat) // 2],
                           "new_tokens": sum(c.get("new_tokens", 0) for c in rows)}
    report = out / "reports" / provider.label / f"{suite}.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"suite": suite, "label": provider.label, "jun_metrics": jun, "turn_ok": turn_ok,
                                  "problems": problems, "calls": calls}, ensure_ascii=False, indent=1, default=str) + "\n",
                      encoding="utf-8")
    return {
        "all": score(lambda c: True), "without_affected": score(lambda c: c not in affected),
        "affected": {**score(lambda c: c in affected), "ids": affected},
        "without_affected_turns": {"turns_passed": sum(clean_turns.values()), "turns": len(clean_turns),
                                   "excluded": affected_turns},
        "jun_metrics": {k: v for k, v in jun.items() if k != "failures"},
        "failed_turns": sorted(k for k, v in turn_ok.items() if not v), "turn_ok": turn_ok,
        "by_stage": by_stage, "seconds": round(time.time() - started), "model_calls": len(calls),
        "json_failures": sum(not c["json_ok"] for c in calls), "report": str(report), "_calls": calls,
    }


def decision(task: str, output):
    """一个步骤“做了什么决定”，去掉每次措辞都不一样的自由文字：调度员的 query、回答的正文、规划 agent 的 evidence"""
    if not isinstance(output, dict):
        return output
    if task == "dispatch":
        return [{k: v for k, v in a.items() if k != "query"} for a in output.get("actions", []) if isinstance(a, dict)]
    if task == "qa":
        return {"found": output.get("found"), "sources": output.get("sources")}
    if task in ("team_plan", "team_review"):
        return {k: [{kk: vv for kk, vv in w.items() if kk != "evidence"} if isinstance(w, dict) else w for w in v]
                if isinstance(v, list) else v for k, v in output.items()}
    return output


def stage_diff(base: dict, tuned: dict) -> dict:
    """原版和微调版逐轮对比：哪些轮变对了（改善）、变错了（退步），以及那一轮里第一个输出不一样的步骤。
    贪心解码、同样的输入：同一轮里第一个输出不同的步骤就是差别的来源；这一轮完全一样、但前面某轮不同，记成“前面的轮次带过来的”"""
    def by_turn(calls):
        out = {}
        for c in calls:
            dump = lambda x: json.dumps(x, ensure_ascii=False, sort_keys=True)
            out.setdefault(tuple(c["tag"]), []).append((c["task"], dump(decision(c["task"], c.get("output"))), dump(c.get("output"))))
        return out

    b_calls, t_calls = by_turn(base["_calls"]), by_turn(tuned["_calls"])

    def first_diff(key):
        """先找第一个“决定”不同的步骤；决定都一样，再找第一个只是措辞不同的（多半是回答问题的正文）"""
        b, t = b_calls.get(key, []), t_calls.get(key, [])
        for (bt, bd, _), (tt, td, _) in zip(b, t):
            if bt != tt:
                return f"{bt}→{tt}（调用顺序变了）"
            if bd != td:
                return bt
        if len(b) != len(t):
            return "调用次数不同"
        for (bt, _, bo), (_, _, to) in zip(b, t):
            if bo != to:
                return f"{bt}（只有措辞不同）"
        return None

    def origin(key):
        cid, turn = key
        here = first_diff(key)
        if here:
            return here
        if any(first_diff((cid, k)) for k in range(1, turn)):
            return "前面的轮次带过来的"
        return "模型输出完全一样（规则或行程引擎）"

    flips = {"improved": [], "regressed": []}
    for k in sorted(set(base["turn_ok"]) | set(tuned["turn_ok"])):
        b, t = base["turn_ok"].get(k), tuned["turn_ok"].get(k)
        if b == t or b is None or t is None:
            continue
        cid, turn = k.rsplit("#", 1)
        flips["improved" if t else "regressed"].append({"turn": k, "first_different_stage": origin((cid, int(turn))),
                                                        "leaked_phrase_turn": k in tuned.get("without_affected_turns", {}).get("excluded", {})})
    stages = {}
    for key in set(b_calls) | set(t_calls):
        for (bt, bd, bo), (tt, td, to) in zip(b_calls.get(key, []), t_calls.get(key, [])):
            if bt == tt:
                row = stages.setdefault(bt, {"compared_calls": 0, "different_decisions": 0, "different_text": 0})
                row["compared_calls"] += 1
                row["different_decisions"] += bd != td
                row["different_text"] += bo != to
    count = lambda rows: {s: sum(r["first_different_stage"] == s for r in rows) for s in {r["first_different_stage"] for r in rows}}
    return {"improved": flips["improved"], "regressed": flips["regressed"],
            "improved_by_stage": count(flips["improved"]), "regressed_by_stage": count(flips["regressed"]),
            "outputs_by_stage": stages}


def conversation_table(summary: dict) -> str:
    lines = ["| 题目 | 模式 | 组全对 | 轮 | 去掉受影响的组：组 | 去掉受影响的组：轮 | 只去掉受影响的轮 | 受影响组/轮 | 调用 | JSON 失败 |",
             "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for suite, by_mode in summary["results"].items():
        if suite not in CONV_SUITES:
            continue
        for mode, r in by_mode.items():
            a, w, wt = r["all"], r["without_affected"], r["without_affected_turns"]
            lines.append(f"| {suite} | {mode} | {a['cases_passed']}/{a['cases']} | {a['turns_passed']}/{a['turns']} | "
                         f"{w['cases_passed']}/{w['cases']} | {w['turns_passed']}/{w['turns']} | {wt['turns_passed']}/{wt['turns']} | "
                         f"{r['affected']['cases']}/{len(wt['excluded'])} | {r['model_calls']} | {r['json_failures']} |")
    return "\n".join(lines)


def table(summary: dict) -> str:
    modes = [m for m in ("base", "finetuned") if any(m in r for r in summary["results"].values())]
    lines = ["| 题目 | " + " | ".join(f"{m} 全部 | {m} 去掉受影响" for m in modes) + " | 受影响题数 |",
             "|---|" + "---:|---:|" * len(modes) + "---:|"]
    for suite, by_mode in summary["results"].items():
        if suite in CONV_SUITES:
            continue
        cells = []
        for m in modes:
            r = by_mode.get(m)
            cells += [f"{r['all']['passed']}/{r['all']['cases']}", f"{r['without_affected']['passed']}/{r['without_affected']['cases']}"] if r else ["", ""]
        any_r = next(iter(by_mode.values()))
        lines.append(f"| {suite} | " + " | ".join(cells) + f" | {any_r['affected']['cases']} |")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--model", default="Qwen/Qwen4-35B-A3B")
    parser.add_argument("--tokenizer", help="默认用模型自带的 tokenizer-compat/（和训练一样）")
    parser.add_argument("--adapter", help="LoRA 目录（train_lora.py 存的 adapter/）；只跑 base 可以不给")
    parser.add_argument("--tag", default="intake-v2", help="微调版在报告和录音里的名字：qwen4-<tag>-hf")
    parser.add_argument("--modes", default="base,finetuned")
    parser.add_argument("--suites", default=",".join(SUITES), help=f"可选：{', '.join(ALL_SUITES)}；all = 全部六套")
    parser.add_argument("--limit", type=int, default=0, help="每套只跑前 N 题（试跑）")
    parser.add_argument("--out", type=Path, default=HERE / "reports" / "hf")
    parser.add_argument("--stack-sample", type=float, default=0, help="诊断：每 N 秒记一次主线程 Python 栈（0 = 关）")
    parser.add_argument("--profile-calls", default="", help="诊断：用 torch.profiler 录这些调用，比如 first,intake,qa,dispatch")
    parser.add_argument("--replay-jun", action="store_true",
                        help="CPU 预检：不加载模型，回放 Jun 的 Ollama Qwen4 录音走同一套代码，分数必须和他的一样")
    args = parser.parse_args()
    modes = [m.strip() for m in args.modes.split(",") if m.strip()]
    suites = list(ALL_SUITES) if args.suites == "all" else [s.strip() for s in args.suites.split(",") if s.strip()]
    if set(modes) - {"base", "finetuned"} or set(suites) - set(ALL_SUITES):
        raise SystemExit(f"--modes 只能是 base / finetuned，--suites 只能是 {', '.join(ALL_SUITES)}")
    planner = check_planner() if set(suites) & set(CONV_SUITES) else None  # 加载模型前先查
    if args.replay_jun:
        out = evaluate(None, None, args.out, ["base"], suites, limit=args.limit, tag=args.tag,
                       meta={"preflight": "replay of Jun's Ollama qwen4:35b-a3b-q4_K_M recordings", "planner": planner},
                       replay=True)
        return preflight_verdict(out, suites)
    if "finetuned" in modes and not args.adapter:
        raise SystemExit("要跑 finetuned 得给 --adapter")
    print("ARGS " + json.dumps({"modes": modes, "suites": suites, "limit": args.limit, "adapter": args.adapter,
                                "stack_sample": args.stack_sample, "profile_calls": args.profile_calls}, ensure_ascii=False),
          flush=True)  # 提交时参数有没有被截断，看这一行
    diag = args.out / ("diag-" + dt.datetime.now().strftime("%Y%m%dT%H%M%S"))
    if args.stack_sample or args.profile_calls:
        diag.mkdir(parents=True, exist_ok=True)
        print("诊断输出：", diag, flush=True)
    if args.profile_calls:
        PROFILE.update(what={w.strip() for w in args.profile_calls.split(",") if w.strip()}, dir=diag)
    model, tokenizer = load(args)
    if args.stack_sample:  # 加载完再开始记，只记评测时的栈
        global SAMPLER
        SAMPLER = StackSampler(diag / "stacks.jsonl", args.stack_sample).start()
    evaluate(model, tokenizer, args.out, modes, suites, limit=args.limit, tag=args.tag,
             meta={"model": args.model, "adapter": args.adapter, "planner": planner})
    return 0


def preflight_verdict(out: Path, suites: list[str]) -> int:
    summary = json.loads((out / "summary.json").read_text(encoding="utf-8"))
    bad = []
    for suite in suites:
        r = summary["results"][suite]["base"]["all"]
        got = (r["cases_passed"], r["cases"], r["turns_passed"], r["turns"]) if suite in CONV_SUITES else (r["passed"], r["cases"])
        ok = got == JUN_EXPECTED[suite]
        print(f"预检 {suite}: 得到 {got}，Jun 的 {JUN_EXPECTED[suite]} → {'一致' if ok else '不一致'}")
        bad += [] if ok else [suite]
    print("预检通过" if not bad else f"预检没过：{bad}")
    return 1 if bad else 0


def evaluate(model, tokenizer, out_root: Path, modes: list[str], suites: list[str], limit: int = 0,
             tag: str = "intake-v2", meta: dict | None = None, replay: bool = False) -> Path:
    """模型已经在显存里：依次跑 modes × suites，写 summary.json / summary.md，返回结果目录"""
    if not replay:
        for_inference(model)
        if "finetuned" in modes and not hasattr(model, "disable_adapter"):
            raise SystemExit("要跑 finetuned，模型得带 LoRA（PeftModel）")
    phrases = leaked_phrases()
    out = Path(out_root) / dt.datetime.now().strftime("%Y%m%dT%H%M%S")
    out.mkdir(parents=True, exist_ok=True)
    summary: dict = {**(meta or {}), "leaked_phrases": len(phrases),
                     "settings": {"dtype": "bfloat16", "decoding": "greedy", "max_new_tokens": MAX_NEW,
                                  "max_new_tokens_by_task": MAX_NEW_BY_TASK, "plan": False,
                                  "chat_template": "tokenizer-compat, enable_thinking=False", "json_constrained": False,
                                  "adapter_scope": "all LLM stages", "limit": limit},
                     "results": {}, "stage_diff": {}}
    calls_kept: dict = {}
    for mode in modes:
        label = "qwen4-base-hf" if mode == "base" else f"qwen4-{tag}-hf"
        provider = HFProvider(model, tokenizer, label, adapter_on=(mode == "finetuned"))
        for suite in suites:
            print(f"\n===== {label} · {suite} · {dt.datetime.now():%H:%M} =====", flush=True)
            if replay:
                from nps_copilot.providers import ReplayProvider
                provider.replay = ReplayProvider(HERE / "recordings" / JUN_RECORDINGS[suite])
            if suite in CONV_SUITES:
                result = run_conversation_suite(suite, provider, out, limit, phrases)
                calls_kept[(suite, mode)] = result
                result = {k: v for k, v in result.items() if k != "_calls"}
                a = result["all"]
                print(f"{label} {suite}: {a['cases_passed']}/{a['cases']} 组全对，{a['turns_passed']}/{a['turns']} 轮", flush=True)
            else:
                result = run_suite(suite, provider, out, limit, phrases)
            summary["results"].setdefault(suite, {})[mode] = result
            if suite in CONV_SUITES and mode == "finetuned" and (suite, "base") in calls_kept:
                summary["stage_diff"][suite] = stage_diff(calls_kept[(suite, "base")], calls_kept[(suite, "finetuned")])
            (out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1, default=str) + "\n", encoding="utf-8")
    md = [t for t in (table(summary) if set(suites) - set(CONV_SUITES) else "", conversation_table(summary)
                      if set(suites) & set(CONV_SUITES) else "") if t]
    (out / "summary.md").write_text("\n\n".join(md) + "\n", encoding="utf-8")
    print("\n" + "\n\n".join(md))
    print("汇总：", out / "summary.json")
    return out

if __name__ == "__main__":
    raise SystemExit(main())
