"""把 Qwen4 训练要用的 Hugging Face hub kernel 提前下载进 HF_HOME（要联网；GPU 作业里是 HF_HUB_OFFLINE=1，下不了）。

12-09 的冒烟测试：权重已经全部进了显存（104 GiB），然后 transformers 要 kernels-community/activation 第 2 版，
本地缓存里没有、又是离线模式，加载报错。版本号照抄 transformers 5.27 的 integrations/hub_kernels.py。

  HF_HOME=$WORK/hf python prefetch_kernels.py
"""
from __future__ import annotations

import inspect
import json
import os
import sys

# (仓库, 版本, 用在哪)：只列 Qwen4 会碰到的
KERNELS = [
    ("kernels-community/activation", 2, "SiLU 等激活函数（报错的就是它）"),
    ("kernels-community/fla", 3, "Gated DeltaNet 的 chunk_gated_delta_rule、FusedRMSNormGated"),
    ("kernels-community/mamba-ssm", 7, "causal_conv1d_fn（DeltaNet 和 PLE 的短卷积）"),
    ("kernels-community/liger-kernels", 4, "RMSNorm"),
    ("kernels-community/rotary", 2, "RoPE"),
]


def check_offline() -> int:
    """离线（HF_HUB_OFFLINE=1）下按同样的版本号能不能从缓存里找到，再 import 一遍看缺不缺依赖。
    纯 Triton/Python 的（fla、liger、einops）在 CPU 节点上就能 import；编译好的 .so 要 GPU 节点上的 CUDA 驱动，这里 import 失败不算数"""
    import kernels

    failed = []
    for repo, version, _ in KERNELS:
        row = {"repo": repo, "version": version}
        try:
            row["cached"] = str(kernels.install_kernel(repo, version=version, local_files_only=True))
        except Exception as error:
            row["cached"] = False
            row["error"] = f"{type(error).__name__}: {error}"
            failed.append(repo)
        if row["cached"]:
            try:
                module = kernels.get_kernel(repo, version=version)
                row["import"] = "ok"
                row["exports"] = sorted(name for name in dir(module) if not name.startswith("_"))[:12]
            except Exception as error:
                row["import"] = f"{type(error).__name__}: {str(error)[:300]}"
        print(json.dumps(row, ensure_ascii=False))
    print("离线缓存都找得到" if not failed else f"离线找不到：{failed}")
    return 1 if failed else 0


def main() -> int:
    if "--check-offline" in sys.argv:
        return check_offline()
    if os.environ.get("HF_HUB_OFFLINE", "0") not in ("0", "", "false", "False"):
        print("HF_HUB_OFFLINE 开着：下载要联网，先 unset HF_HUB_OFFLINE")
        return 2
    import kernels

    print("kernels", getattr(kernels, "__version__", "?"), "HF_HOME", os.environ.get("HF_HOME"))
    print("install_kernel", inspect.signature(kernels.install_kernel))
    results = []
    for repo, version, why in KERNELS:
        row = {"repo": repo, "version": version, "why": why}
        try:
            try:
                path = kernels.install_kernel(repo, version=version)
            except TypeError:  # 这个版本的 install_kernel 不收 version=：改用 get_kernel（会顺便 import，CPU 节点上可能 import 失败但已经下好）
                kernels.get_kernel(repo, version=version)
                path = "(get_kernel)"
            row["ok"] = True
            # 路径里应该有 torch211…cu128…x86_64-linux：和 GPU 节点上的 venv 一致才用得上
            row["path"] = str(path)
        except Exception as error:  # 记下来接着下一个，最后一起报
            row["ok"] = False
            row["error"] = f"{type(error).__name__}: {error}"
        print(json.dumps(row, ensure_ascii=False))
        results.append(row)
    failed = [row["repo"] for row in results if not row["ok"]]
    print("全部下好了" if not failed else f"没下成：{failed}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
