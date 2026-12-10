#!/bin/bash
# 联网下载 Qwen4 要用的 hub kernel 到 $WORK/hf（只用 CPU）。GPU 作业是离线模式，缺了会在加载最后一步报错
#   sbatch --chdir=$WORK/logs --export=ALL,WORK=...,REPO=... copilot/train/slurm/prefetch_kernels.sbatch
#SBATCH --job-name=qwen4-prefetch-kernels
#SBATCH --partition=short
#SBATCH --time=00:30:00
#SBATCH --cpus-per-task=2
#SBATCH --mem=8G
#SBATCH --output=%x-%j.out

set -euo pipefail
WORK=${WORK:-$HOME/qwen4-work}
REPO=${REPO:-$HOME/Team}
export HF_HOME="$WORK/hf"
unset HF_HUB_OFFLINE
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
tar xzf "$WORK/venv.tar.gz" -C "$LOCAL"
module load anaconda3/2024.06
export VIRTUAL_ENV="$LOCAL/venv" PATH="$LOCAL/venv/bin:$PATH" PYTHONNOUSERSITE=1
python -c "import torch; print('torch', torch.__version__, 'cuda', torch.version.cuda)"
if [ "${CHECK_OFFLINE:-0}" = 1 ]; then
  # 只查：离线模式下缓存找不找得到、import 缺不缺依赖；顺便看计算节点上有没有 Triton 编译要用的 gcc
  export HF_HUB_OFFLINE=1
  echo "gcc: $(command -v gcc) $(gcc --version | head -1)"
  python -c "import triton; print('triton', triton.__version__)"
  python "$REPO/copilot/train/prefetch_kernels.py" --check-offline
else
  python "$REPO/copilot/train/prefetch_kernels.py"
fi
ls -d "$HF_HOME"/hub/kernels--* 2>/dev/null || true
