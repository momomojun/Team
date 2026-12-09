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
import re
from collections import Counter
from pathlib import Path

MODEL = "Qwen/Qwen4-35B-A3B"
# 默认只挂注意力层的投影：MoE 的专家层常是合在一起的大张量，挂 LoRA 容易不支持、显存也大；--inspect 看过再改
DEFAULT_TARGETS = "q_proj,k_proj,v_proj,o_proj"


def load_model(args):
    import torch
    import transformers

    kwargs = {"torch_dtype": torch.bfloat16, "device_map": "auto", "trust_remote_code": True}
    if args.load_4bit:
        kwargs["quantization_config"] = transformers.BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16, bnb_4bit_use_double_quant=True)
    last = None
    for name in ("AutoModelForMultimodalLM", "AutoModelForImageTextToText", "AutoModelForCausalLM"):
        loader = getattr(transformers, name, None)
        if loader is None:
            continue
        try:
            return loader.from_pretrained(args.model, **kwargs)
        except (ValueError, KeyError, TypeError) as error:  # 这个类不认这个模型：换下一个
            last = error
    raise SystemExit(f"加载不了 {args.model}：{last}")


def tokenizer_of(args):
    import transformers

    try:
        return transformers.AutoTokenizer.from_pretrained(args.model, trust_remote_code=True)
    except (ValueError, OSError):
        return transformers.AutoProcessor.from_pretrained(args.model, trust_remote_code=True).tokenizer


def inspect(args) -> None:
    import torch

    model = load_model(args)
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


def train(args) -> None:
    import transformers
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

    tokenizer = tokenizer_of(args)
    train_set = dataset(tokenizer, args.data / "train.jsonl", args.max_len)
    val_set = dataset(tokenizer, args.data / "val.jsonl", args.max_len)
    model = load_model(args)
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
    # 预热 3% 的步数，自己算：transformers 5 去掉了 warmup_ratio（12-09 在集群上碰到）
    per_epoch = -(-len(train_set) // (args.batch * args.accum))
    total = args.max_steps if args.max_steps > 0 else int(per_epoch * args.epochs)
    config = transformers.TrainingArguments(
        output_dir=str(args.out), per_device_train_batch_size=args.batch, gradient_accumulation_steps=args.accum,
        learning_rate=args.lr, num_train_epochs=args.epochs, max_steps=args.max_steps, lr_scheduler_type="cosine",
        warmup_steps=max(1, round(total * 0.03)), bf16=True, logging_steps=10, eval_strategy="steps", eval_steps=args.save_steps,
        save_strategy="steps", save_steps=args.save_steps, save_total_limit=3, report_to="none",
        gradient_checkpointing=True, remove_unused_columns=False)
    trainer = transformers.Trainer(model=model, args=config, train_dataset=train_set, eval_dataset=val_set,
                                   data_collator=collate(tokenizer.pad_token_id or tokenizer.eos_token_id))
    trainer.train(resume_from_checkpoint=True if args.resume else None)
    import torch
    if torch.cuda.is_available():
        print(f"显存最高占用 {torch.cuda.max_memory_allocated() / 2**30:.1f} GiB（{torch.cuda.get_device_name(0)}）")
    model.save_pretrained(args.out / "adapter")
    tokenizer.save_pretrained(args.out / "adapter")
    manifest = json.loads((args.data / "manifest.json").read_text(encoding="utf-8")) if (args.data / "manifest.json").exists() else {}
    (args.out / "train-info.json").write_text(json.dumps({"base": args.model, "targets": args.targets, "rank": args.rank, "lr": args.lr,
                                                          "epochs": args.epochs, "load_4bit": args.load_4bit, "data": manifest},
                                                         ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("训练完了，LoRA 存在", args.out / "adapter")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--model", default=MODEL, help="Hugging Face 上的名字，或者已经下载好的目录")
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parent / "data")
    parser.add_argument("--out", type=Path, default=Path("runs/qwen4-intake"))
    parser.add_argument("--inspect", action="store_true", help="只列出模型里的线性层名字和个数，不训练")
    parser.add_argument("--load-4bit", action="store_true", help="QLoRA：底座按 4-bit 加载（省显存，MoE 的专家层不一定支持）")
    parser.add_argument("--targets", default=DEFAULT_TARGETS, help="LoRA 挂在哪些层（逗号分隔；re: 开头是正则），先 --inspect 看名字")
    parser.add_argument("--rank", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--epochs", type=float, default=2)
    parser.add_argument("--max-steps", type=int, default=-1, help="试跑用：只训这么多步")
    parser.add_argument("--batch", type=int, default=2)
    parser.add_argument("--accum", type=int, default=8)
    parser.add_argument("--max-len", type=int, default=3072)
    parser.add_argument("--save-steps", type=int, default=100)
    parser.add_argument("--resume", action="store_true", help="从 --out 里最近的检查点接着训（作业时限到了以后）")
    args = parser.parse_args()
    inspect(args) if args.inspect else train(args)


if __name__ == "__main__":
    main()
