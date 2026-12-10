#!/bin/bash
# 只用 CPU 查训练数据：分词器、模板、特殊 token、长度、会被扔掉的样本。不加载模型、不要 GPU
#   sbatch --chdir=$WORK/logs --export=ALL,WORK=...,REPO=... copilot/train/slurm/validate_data.sbatch
#SBATCH --job-name=qwen4-validate-data
#SBATCH --partition=short
#SBATCH --time=00:30:00
#SBATCH --cpus-per-task=4
#SBATCH --mem=16G
#SBATCH --output=%x-%j.out

set -euo pipefail
WORK=${WORK:-$HOME/qwen4-work}
REPO=${REPO:-$HOME/Team}
export HF_HOME="$WORK/hf" HF_HUB_OFFLINE=1
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
tar xzf "$WORK/venv.tar.gz" -C "$LOCAL"
module load anaconda3/2024.06
export VIRTUAL_ENV="$LOCAL/venv" PATH="$LOCAL/venv/bin:$PATH" PYTHONNOUSERSITE=1 CUDA_VISIBLE_DEVICES=""
python -c "import sys; assert sys.prefix == '$LOCAL/venv', sys.prefix; print('python', sys.executable)"
cd "$REPO/copilot/train"
python train_lora.py --validate-data --data "$REPO/copilot/train/data" --out "$WORK/runs/data-check" ${EXTRA:-}
