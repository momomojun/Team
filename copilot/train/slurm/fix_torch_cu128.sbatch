#!/bin/bash
# 12-08：Explorer 的 H200 节点驱动是 570.86（最高 CUDA 12.8），PyPI 默认的 torch 是 CUDA 13.2 的，用不了 GPU。
# 把打包好的 venv 里的 torch 换成 cu128 的版本，再打包回去。只用 CPU。
#SBATCH --job-name=qwen4-fix-torch
#SBATCH --partition=short
#SBATCH --time=01:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --output=%x-%j.out
set -euo pipefail
WORK=${WORK:-/scratch/$USER/qwen4}
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
export PIP_CACHE_DIR="$LOCAL/pip-cache"
tar xzf "$WORK/venv.tar.gz" -C "$LOCAL"
module load anaconda3/2024.06
# venv 是在另一个目录建好再打包的：activate 脚本里写死了旧路径，不能 source，直接把本地的 bin 放到 PATH 最前面
export VIRTUAL_ENV="$LOCAL/venv" PATH="$LOCAL/venv/bin:$PATH" PYTHONNOUSERSITE=1
python -c "import sys; assert sys.prefix == '$LOCAL/venv', sys.prefix; print('python', sys.executable)"
python -m pip install -q --force-reinstall --no-deps torch --index-url https://download.pytorch.org/whl/cu128
python -m pip install -q torch --index-url https://download.pytorch.org/whl/cu128
python -c "import torch, transformers, peft; print('torch', torch.__version__, 'cuda', torch.version.cuda, 'transformers', transformers.__version__, 'peft', peft.__version__)"
python -m pip freeze > "$WORK/requirements.lock.txt"
tar czf "$LOCAL/venv.tar.gz" -C "$LOCAL" venv
cp "$LOCAL/venv.tar.gz" "$WORK/venv.tar.gz.new" && mv "$WORK/venv.tar.gz.new" "$WORK/venv.tar.gz"
ls -lh "$WORK/venv.tar.gz"
echo 完成
