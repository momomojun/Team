"""把训好的 LoRA 合进底座，存成完整的 Hugging Face 模型目录（之后用 llama.cpp 转 GGUF、放进 Ollama）。

用法（集群上，容器里跑；只要 CPU）：python merge_lora.py --base <底座目录> --adapter <runs/.../adapter> --out <合并后的目录>
底座目录里除了权重以外的文件（config、分词器、聊天模板、图片预处理的配置）原样拷过去，转 GGUF 时要用。
"""
from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--adapter", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    import torch
    import transformers
    from peft import PeftModel

    args.out.mkdir(parents=True, exist_ok=True)
    for path in args.base.iterdir():
        if path.is_file() and not path.name.endswith(".safetensors") and path.name != "model.safetensors.index.json":
            shutil.copy2(path, args.out / path.name)
    loader = getattr(transformers, "AutoModelForImageTextToText", None) or transformers.AutoModelForCausalLM
    model = loader.from_pretrained(args.base, dtype=torch.bfloat16, device_map="cpu")
    model = PeftModel.from_pretrained(model, args.adapter).merge_and_unload()
    model.save_pretrained(args.out, safe_serialization=True)
    info = args.adapter.parent / "train-info.json"
    if info.exists():
        shutil.copy2(info, args.out / "train-info.json")
    print(json.dumps({"merged": str(args.out), "files": sorted(p.name for p in args.out.iterdir())}, ensure_ascii=False))


if __name__ == "__main__":
    main()
