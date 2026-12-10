"""在学校集群（Explorer，一张 H200）上给本机 Qwen4 做 LoRA 微调：只学 Intake（从一句话里逐字摘条件、输出 JSON）。

  python train_lora.py --inspect                               # 先看模型里有哪些线性层（选 LoRA 挂在哪），不训练
  python train_lora.py --data data --out runs/qwen4-intake     # 训练；8 小时的作业时限到了用 --resume 接着训

12-07 写好、还没在集群上跑过：Qwen4-35B-A3B 是多模态的 MoE（官方示例用 AutoModelForMultimodalLM），各层的模块名、
4-bit 量化对专家层支不支持，都要先 --inspect、先用 --max-steps 20 试一下再正式跑。见 README.md。
只算 assistant（要输出的 JSON）那一段的 loss：system 提示词和用户的话不学。
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import re
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

MODEL = "Qwen/Qwen4-35B-A3B"
# 12-09 在 H200 上 --inspect 过（Qwen4MoeForConditionalGeneration，40 层）：
# - 10 层全注意力：q_proj / k_proj / v_proj / o_proj（还有稀疏注意力的 index_qk_proj，不挂）
# - 30 层 Gated DeltaNet：in_proj_qkv / in_proj_z / out_proj（in_proj_a / in_proj_b 是很小的门控，不挂）
# - 专家是合在一起的大张量（不是 Linear），挂不了；gate/up/down_proj 各 40 个是共享专家
# - qkv / proj / linear_fc1 / linear_fc2 是视觉编码器，input_mix_* / block_inject_weight 是 n-gram 嵌入，都不挂
# 默认挂两种注意力的投影：40 层都有 LoRA
DEFAULT_TARGETS = "q_proj,k_proj,v_proj,o_proj,in_proj_qkv,in_proj_z,out_proj"


def load_model(args):
    import torch
    import transformers

    # 整个模型放在一张卡上（bf16 约 106 GB，H200 有 140 GB）：device_map="auto" 会留余量、把几层挪到 CPU，训练会慢很多
    kwargs = {"dtype": torch.bfloat16, "device_map": {"": 0}, "trust_remote_code": True}
    if args.load_4bit:
        kwargs["quantization_config"] = transformers.BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16, bnb_4bit_use_double_quant=True)
    last = None
    for name in ("AutoModelForMultimodalLM", "AutoModelForImageTextToText", "AutoModelForCausalLM"):
        loader = getattr(transformers, name, None)
        if loader is None:
            continue
        started = time.monotonic()
        try:
            model = loader.from_pretrained(args.model, **kwargs)
        except torch.OutOfMemoryError as error:  # 这是第一次加载（下面别的错误不会再试下一个），所以 OOM 就是底座放不下
            print(json.dumps({"stage": "load", "loader": name, "oom": str(error).splitlines()[0], **gpu_memory()}, ensure_ascii=False))
            raise SystemExit("底座在一张卡上放不下：要么量化（专家层 bnb 不支持），要么多卡切分") from error
        except (ValueError, KeyError, TypeError) as error:
            # 只有“这个类不认这个模型”才换下一个。别的错误（比如 12-09 的 hub kernel 缺失）往往发生在权重已经
            # 加载进显存之后：再换一个类重新加载，显存里还压着上一份 104 GiB，必然 OOM，还会误报“放不下”
            if "Unrecognized configuration class" not in str(error):
                print(json.dumps({"stage": "load", "loader": name, "error": f"{type(error).__name__}: {error}", **gpu_memory()},
                                 ensure_ascii=False))
                raise
            print(f"{name} 不认这个模型，换下一个：{error}")
            last = error
            continue
        print(f"{name} 加载用了 {time.monotonic() - started:.0f} 秒")
        return model
    raise SystemExit(f"加载不了 {args.model}：{last}")


def gpu_memory() -> dict:
    import torch

    if not torch.cuda.is_available():
        return {}
    gib = 1024 ** 3
    free, total = torch.cuda.mem_get_info(0)
    return {"allocated_gib": round(torch.cuda.memory_allocated(0) / gib, 2),
            "reserved_gib": round(torch.cuda.memory_reserved(0) / gib, 2),
            "peak_allocated_gib": round(torch.cuda.max_memory_allocated(0) / gib, 2),
            "peak_reserved_gib": round(torch.cuda.max_memory_reserved(0) / gib, 2),
            "device_used_gib": round((total - free) / gib, 2), "device_total_gib": round(total / gib, 2)}


def placement(model) -> dict:
    """参数按 dtype、按设备各占多少 GiB；不在 GPU 上的列出来（有就说明被挪到 CPU/磁盘了）"""
    gib = 1024 ** 3
    by_dtype: Counter = Counter()
    by_device: Counter = Counter()
    buffers: Counter = Counter()
    off_gpu: Counter = Counter()
    for name, param in model.named_parameters():
        size = param.numel() * param.element_size()
        by_dtype[str(param.dtype).replace("torch.", "")] += size
        by_device[str(param.device)] += size
        if param.device.type != "cuda":
            off_gpu[name] += size
    for _, buffer in model.named_buffers():  # 缓冲区很小（RoPE 频率、n-gram 偏移），单独记，不算进“参数在哪”
        buffers[str(buffer.device)] += buffer.numel() * buffer.element_size()
    return {"by_dtype_gib": {k: round(v / gib, 2) for k, v in by_dtype.most_common()},
            "by_device_gib": {k: round(v / gib, 2) for k, v in by_device.most_common()},
            "buffers_by_device_gib": {k: round(v / gib, 3) for k, v in buffers.most_common()},
            "hf_device_map": sorted(set(map(str, (getattr(model, "hf_device_map", None) or {}).values()))),
            "off_gpu_largest": {k: round(v / gib, 3) for k, v in off_gpu.most_common(10)}}


def report(model, stage: str, out: Path | None = None) -> dict:
    info = {"stage": stage, **placement(model), **gpu_memory()}
    print(json.dumps(info, ensure_ascii=False, indent=2))
    if out is not None:
        out.mkdir(parents=True, exist_ok=True)
        with (out / "memory-report.jsonl").open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(info, ensure_ascii=False) + "\n")
    return info


def tokenizer_path(args) -> str:
    """默认用模型自带的 tokenizer-compat/（标准 tokenizer.json + Jinja 模板，不用 trust_remote_code）。
    官方的 tokenization_qwen4.py 要 tiktoken、xgrammar，而且只认 tokenize=True、reasoning_effort，和 encode() 不合。
    Ollama 线上也是按模板拼提示词，compat 更接近部署时的样子。"""
    if args.tokenizer:
        return args.tokenizer
    if Path(args.model).is_dir():
        return str(Path(args.model) / "tokenizer-compat")
    from huggingface_hub import try_to_load_from_cache

    cached = try_to_load_from_cache(args.model, "tokenizer-compat/tokenizer.json")
    if not isinstance(cached, str):
        raise SystemExit(f"缓存里没有 {args.model} 的 tokenizer-compat/：用 --tokenizer 指定目录")
    return str(Path(cached).parent)


def tokenizer_of(args):
    import transformers

    path = tokenizer_path(args)
    print("tokenizer:", path)
    return transformers.AutoTokenizer.from_pretrained(path, trust_remote_code=False)


def validate_data(args) -> None:
    """只用 CPU：查分词器、模板、特殊 token、长度，以及会被扔掉/截断的样本。结果写 --out/data-report.json"""
    tokenizer = tokenizer_of(args)
    special = {name: (getattr(tokenizer, name), getattr(tokenizer, name + "_id"))
               for name in ("bos_token", "eos_token", "pad_token", "unk_token")}
    marks = {tok: tokenizer.convert_tokens_to_ids(tok) for tok in ("<|im_start|>", "<|im_end|>", "<|endoftext|>", "<think>", "</think>")}
    problems: Counter = Counter()
    examples: dict[str, list] = {}
    report_out: dict = {"tokenizer": tokenizer_path(args), "class": tokenizer.__class__.__name__,
                        "vocab_size": len(tokenizer), "special_tokens": special, "marker_ids": marks}

    def note(kind: str, detail) -> None:
        problems[kind] += 1
        examples.setdefault(kind, [])
        if len(examples[kind]) < 3:
            examples[kind].append(detail)

    for split in ("train", "val"):
        rows = [json.loads(line) for line in (args.data / f"{split}.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
        lengths, label_lengths, dropped = [], [], 0
        for index, row in enumerate(rows):
            messages = row["messages"]
            roles = [m["role"] for m in messages]
            if roles[-1] != "assistant" or roles.count("assistant") != 1:
                note("unexpected_roles", {"split": split, "row": index, "roles": roles})
            prompt = tokenizer.apply_chat_template(messages[:-1], tokenize=False, add_generation_prompt=True, enable_thinking=False)
            # 模板自己把整段对话（含答案）拼出来，应该和 encode() 手拼的 prompt + 答案 + eos 一样（最多差结尾换行）
            rendered = tokenizer.apply_chat_template(messages, tokenize=False, enable_thinking=False)
            manual = prompt + messages[-1]["content"] + (tokenizer.eos_token or "")
            if rendered.rstrip("\n") != manual.rstrip("\n"):
                note("template_mismatch", {"split": split, "row": index, "template_tail": rendered[-160:], "manual_tail": manual[-160:]})
            prompt_ids = tokenizer(prompt, add_special_tokens=False)["input_ids"]
            ids = tokenizer(manual, add_special_tokens=False)["input_ids"]
            if ids[:len(prompt_ids)] != prompt_ids:  # 分开分词和整串分词在交界处不一致：label 会错位
                note("prompt_boundary_mismatch", {"split": split, "row": index})
            if ids[-1] != tokenizer.eos_token_id:
                note("missing_eos", {"split": split, "row": index, "last": tokenizer.decode(ids[-3:])})
            if tokenizer.unk_token_id is not None and tokenizer.unk_token_id in ids:
                note("unk_token", {"split": split, "row": index})
            answer = tokenizer.decode(ids[len(prompt_ids):])
            if answer.removesuffix(tokenizer.eos_token or "").strip() != messages[-1]["content"].strip():
                note("label_roundtrip_mismatch", {"split": split, "row": index, "decoded": answer[:200]})
            try:
                json.loads(messages[-1]["content"])
            except json.JSONDecodeError:
                note("answer_not_json", {"split": split, "row": index})
            if len(ids) > args.max_len:
                dropped += 1
            lengths.append(len(ids))
            label_lengths.append(len(ids) - len(prompt_ids))
            if split == "train" and index == 0:
                report_out["example_rendered"] = manual
                report_out["example_label_text"] = answer
        lengths.sort()
        label_lengths.sort()
        pick = lambda xs, q: xs[min(len(xs) - 1, int(len(xs) * q))]
        report_out[split] = {"rows": len(rows), "dropped_over_max_len": dropped, "truncated": 0, "max_len": args.max_len,
                             "tokens": {"min": lengths[0], "median": pick(lengths, .5), "p95": pick(lengths, .95),
                                        "p99": pick(lengths, .99), "max": lengths[-1]},
                             "label_tokens": {"min": label_lengths[0], "median": pick(label_lengths, .5), "max": label_lengths[-1]}}
    report_out["training_args_check"] = check_training_kwargs(args)
    if report_out["training_args_check"]["unknown_training_args"]:
        problems["unknown_training_args"] += 1
    if args.eval_after:  # 训练后评测要用的 eval/hf_eval.py、Jun 的 nps_copilot、泄漏短语表能不能导入
        try:
            evaluator = eval_module(args)
            report_out["eval_after_check"] = {"ok": True, "suites": evaluator.suites,
                                              "leaked_phrases": len(evaluator.module.leaked_phrases())}
        except (ImportError, OSError, ValueError, SystemExit) as exc:
            report_out["eval_after_check"] = {"ok": False, "error": repr(exc)}
            problems["eval_after_import"] += 1
    report_out["problems"] = dict(problems)
    report_out["problem_examples"] = examples
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "data-report.json").write_text(json.dumps(report_out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report_out, ensure_ascii=False, indent=2))
    print("没发现问题" if not problems else f"发现问题：{dict(problems)}")


def inspect(args) -> None:
    import torch

    model = load_model(args)
    report(model, "after_load")
    kinds: Counter = Counter()
    paths: Counter = Counter()
    for name, module in model.named_modules():
        if isinstance(module, torch.nn.Linear) or module.__class__.__name__.endswith("Linear4bit"):
            kinds[name.rsplit(".", 1)[-1]] += 1
            # 层号换成 *：看得出哪些在文字部分、哪些在视觉部分（多模态模型两边都有 q_proj 这类名字）
            paths[re.sub(r"\.\d+\.", ".*.", name)] += 1
    print(json.dumps({"class": model.__class__.__name__, "linear_layers": dict(kinds.most_common()),
                      "paths": dict(sorted(paths.items()))}, ensure_ascii=False, indent=2))


def encode(tokenizer, row: dict, max_len: int) -> dict | None:
    """chat 模板拼成一串；system + user 那段的 label 填 -100（不学），只学 assistant 的 JSON"""
    messages = row["messages"]
    prompt = tokenizer.apply_chat_template(messages[:-1], tokenize=False, add_generation_prompt=True, enable_thinking=False)
    full = prompt + messages[-1]["content"] + (tokenizer.eos_token or "")
    prompt_ids = tokenizer(prompt, add_special_tokens=False)["input_ids"]
    ids = tokenizer(full, add_special_tokens=False)["input_ids"]
    if len(ids) > max_len:
        return None
    labels = [-100] * len(prompt_ids) + ids[len(prompt_ids):]
    return {"input_ids": ids, "labels": labels, "attention_mask": [1] * len(ids)}


def dataset(tokenizer, path: Path, max_len: int) -> list[dict]:
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    out = [item for item in (encode(tokenizer, row, max_len) for row in rows) if item]
    print(f"{path.name}：{len(out)}/{len(rows)} 条（超过 {max_len} 个 token 的扔掉）")
    return out


def collate(pad_id: int):
    import torch

    def fn(batch: list[dict]) -> dict:
        width = max(len(item["input_ids"]) for item in batch)
        out = {}
        for key, fill in (("input_ids", pad_id), ("labels", -100), ("attention_mask", 0)):
            out[key] = torch.tensor([item[key] + [fill] * (width - len(item[key])) for item in batch])
        return out
    return fn


def step_metrics(out: Path):
    """每个优化步（= accum 个小批）记：耗时、这一步的显存峰值、loss、grad_norm；写进 --out/step-metrics.jsonl"""
    import torch
    import transformers

    class StepMetrics(transformers.TrainerCallback):
        def __init__(self):
            self.started = 0.0
            self.rows: dict[int, dict] = {}

        def on_step_begin(self, args, state, control, **kwargs):
            torch.cuda.synchronize()
            torch.cuda.reset_peak_memory_stats(0)
            self.started = time.monotonic()

        def on_step_end(self, args, state, control, **kwargs):
            torch.cuda.synchronize()
            self.rows[state.global_step] = {"step": state.global_step,
                                            "seconds": round(time.monotonic() - self.started, 2), **gpu_memory()}

        def on_log(self, args, state, control, logs=None, **kwargs):
            row = self.rows.pop(state.global_step, {"step": state.global_step})
            row.update({k: logs[k] for k in ("loss", "grad_norm", "learning_rate", "eval_loss") if k in (logs or {})})
            print(json.dumps(row, ensure_ascii=False))
            out.mkdir(parents=True, exist_ok=True)
            with (out / "step-metrics.jsonl").open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    return StepMetrics()


def training_kwargs(args) -> dict:
    """TrainingArguments 的参数单独拿出来：GPU 作业在加载模型之前先建一次（错了几秒就报，不用等 5 分钟加载），
    --validate-data 在 CPU 上对照已装 transformers 的参数表检查名字"""
    smoke = 0 < args.max_steps <= 50  # 试跑：每步都记，不中途存检查点
    return dict(
        output_dir=str(args.out), per_device_train_batch_size=args.batch, gradient_accumulation_steps=args.accum,
        learning_rate=args.lr, num_train_epochs=args.epochs, max_steps=args.max_steps, lr_scheduler_type="cosine",
        # transformers v5 去掉了 warmup_ratio：warmup_steps 给小数就是比例（0.03 = 前 3% 的步数）
        warmup_steps=0.03, bf16=True, logging_steps=1 if smoke else 10,
        eval_strategy="no" if smoke else "steps", eval_steps=args.save_steps,
        save_strategy="no" if smoke else "steps", save_steps=args.save_steps, save_total_limit=3, report_to="none",
        gradient_checkpointing=True, gradient_checkpointing_kwargs={"use_reentrant": False},
        remove_unused_columns=False)


def check_training_kwargs(args) -> dict:
    import inspect as pyinspect

    import transformers

    accepted = set(pyinspect.signature(transformers.TrainingArguments.__init__).parameters)
    return {"transformers": transformers.__version__, "unknown_training_args": sorted(set(training_kwargs(args)) - accepted)}


def train(args) -> None:
    import transformers
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

    tokenizer = tokenizer_of(args)
    train_set = dataset(tokenizer, args.data / "train.jsonl", args.max_len)
    val_set = dataset(tokenizer, args.data / "val.jsonl", args.max_len)
    lengths = sorted(len(item["input_ids"]) for item in train_set)
    print(f"训练集 token 数：中位 {lengths[len(lengths) // 2]}，最长 {lengths[-1]}（上限 {args.max_len}）")
    config = transformers.TrainingArguments(**training_kwargs(args))  # 参数名不对就在这里报，别等加载完
    evaluator = eval_module(args) if args.eval_after else None  # 评测代码缺东西也在加载前报
    model = load_model(args)
    loaded = report(model, "after_load", args.out)
    if set(loaded["by_device_gib"]) - {"cuda:0"}:  # 有参数在 CPU/磁盘上：训练会慢几十倍，不如停下来
        raise SystemExit(f"底座没有全放进 GPU：{loaded['by_device_gib']}，先别训")
    # 训练不用 KV cache（梯度检查点也要求关掉）
    model.config.use_cache = False
    if getattr(model.config, "text_config", None) is not None:
        model.config.text_config.use_cache = False
    if args.load_4bit:
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    else:
        model.gradient_checkpointing_enable()
    model.enable_input_require_grads()
    # "re:" 开头是正则（peft 按模块全名整个匹配），比如只挂文字部分：re:.*language_model.*\.(q_proj|k_proj|v_proj|o_proj)
    targets = args.targets[3:] if args.targets.startswith("re:") else [name.strip() for name in args.targets.split(",") if name.strip()]
    lora = LoraConfig(r=args.rank, lora_alpha=args.rank * 2, lora_dropout=0.05, task_type="CAUSAL_LM", target_modules=targets)
    model = get_peft_model(model, lora)
    model.print_trainable_parameters()
    trainable, total = model.get_nb_trainable_parameters()
    report(model, "after_lora", args.out)
    trainer = transformers.Trainer(model=model, args=config, train_dataset=train_set, eval_dataset=val_set,
                                   data_collator=collate(tokenizer.pad_token_id or tokenizer.eos_token_id),
                                   callbacks=[step_metrics(args.out)])
    result = trainer.train(resume_from_checkpoint=True if args.resume else None)
    summary = {"trainable_params": trainable, "total_params": total, "train_runtime_s": round(result.metrics.get("train_runtime", 0)),
               "batch": args.batch, "accum": args.accum, "max_len": args.max_len, "rank": args.rank, **gpu_memory()}
    print(json.dumps({"stage": "summary", **summary}, ensure_ascii=False, indent=2))
    (args.out / "run-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    model.save_pretrained(args.out / "adapter")
    tokenizer.save_pretrained(args.out / "adapter")
    manifest = json.loads((args.data / "manifest.json").read_text(encoding="utf-8")) if (args.data / "manifest.json").exists() else {}
    (args.out / "train-info.json").write_text(json.dumps({"base": args.model, "targets": args.targets, "rank": args.rank, "lr": args.lr,
                                                          "epochs": args.epochs, "load_4bit": args.load_4bit, "data": manifest},
                                                         ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("训练完了，LoRA 存在", args.out / "adapter")
    if evaluator:
        eval_after(evaluator, trainer, model, tokenizer, args)


def eval_module(args):
    """--eval-after：训练完直接用显存里的模型跑四套 Intake 评测（eval/hf_eval.py），不用再加载一次底座"""
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "eval"))
    import hf_eval

    suites = [s.strip() for s in args.eval_suites.split(",") if s.strip()]
    if set(suites) - set(hf_eval.SUITES):
        raise SystemExit(f"--eval-suites 只能是 {', '.join(hf_eval.SUITES)}")
    hf_eval.leaked_phrases()  # 泄漏短语表读不了也先报
    return SimpleNamespace(module=hf_eval, suites=suites)


def eval_after(evaluator, trainer, model, tokenizer, args) -> None:
    import gc

    import torch

    # 优化器状态、梯度不再需要；LoRA 已经存盘，评测出错也不丢训练结果
    trainer.optimizer = trainer.lr_scheduler = None
    del trainer
    model.zero_grad(set_to_none=True)
    gc.collect()
    torch.cuda.empty_cache()
    report(model, "before_eval", args.out)
    start = time.time()
    out = evaluator.module.evaluate(
        model, tokenizer, args.eval_out or args.out / "eval", ["base", "finetuned"], evaluator.suites,
        limit=args.eval_limit, tag=args.eval_tag,
        meta={"model": args.model, "adapter": str(args.out / "adapter"), "loaded_once_with_training": True})
    print(f"训练后评测用了 {round(time.time() - start)} 秒，结果在 {out}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--model", default=MODEL, help="Hugging Face 上的名字，或者已经下载好的目录")
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parent / "data")
    parser.add_argument("--out", type=Path, default=Path("runs/qwen4-intake"))
    parser.add_argument("--inspect", action="store_true", help="只列出模型里的线性层名字和个数，不训练")
    parser.add_argument("--validate-data", action="store_true", help="只用 CPU 查分词器、模板、长度，不加载模型")
    parser.add_argument("--tokenizer", help="分词器目录；默认用模型自带的 tokenizer-compat/")
    parser.add_argument("--load-4bit", action="store_true", help="QLoRA：底座按 4-bit 加载（省显存，MoE 的专家层不一定支持）")
    parser.add_argument("--targets", default=DEFAULT_TARGETS, help="LoRA 挂在哪些层（逗号分隔；re: 开头是正则），先 --inspect 看名字")
    parser.add_argument("--rank", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--epochs", type=float, default=2)
    parser.add_argument("--max-steps", type=int, default=-1, help="试跑用：只训这么多步")
    parser.add_argument("--batch", type=int, default=1)
    parser.add_argument("--accum", type=int, default=8)
    parser.add_argument("--max-len", type=int, default=2048)
    parser.add_argument("--save-steps", type=int, default=100)
    parser.add_argument("--resume", action="store_true", help="从 --out 里最近的检查点接着训（作业时限到了以后）")
    parser.add_argument("--eval-after", action="store_true", help="训练完在同一个作业里跑原版 vs 微调版的 Intake 评测（只加载一次底座）")
    parser.add_argument("--eval-suites", default="intake-v1,holdout-v1,holdout-v2,regional-v1")
    parser.add_argument("--eval-limit", type=int, default=0, help="每套只评前 N 题（试跑）")
    parser.add_argument("--eval-tag", default="intake-v2", help="微调版在评测报告里的名字：qwen4-<tag>-hf")
    parser.add_argument("--eval-out", type=Path, help="评测结果目录；默认 <--out>/eval")
    args = parser.parse_args()
    if args.validate_data:
        validate_data(args)
    elif args.inspect:
        inspect(args)
    else:
        train(args)


if __name__ == "__main__":
    main()
