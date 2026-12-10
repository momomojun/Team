#!/bin/bash
# CPU 预检（不用 GPU）：回放 Jun 12-08 用 Ollama Qwen4 录的音，走 hf_eval.py 同一套代码和真的行程引擎，
# 六套题的分数必须和他的一模一样（少了行程引擎的文件时分数会悄悄变低，不报错）。
#   sbatch -A <account> --chdir=$WORK/logs --export=ALL,WORK=...,REPO=... copilot/train/slurm/eval_preflight.sbatch
#SBATCH --job-name=qwen4-eval-preflight
#SBATCH --partition=short
#SBATCH --time=00:30:00
#SBATCH --cpus-per-task=4
#SBATCH --mem=16G
#SBATCH --output=%x-%j.out

set -euo pipefail
WORK=${WORK:-$HOME/qwen4-work}
REPO=${REPO:-$HOME/Team}
[ -d "$REPO/copilot" ] || { echo "REPO=$REPO 下面没有 copilot/"; exit 1; }
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
tar xzf "$WORK/venv.tar.gz" -C "$LOCAL"
module load anaconda3/2024.06
export VIRTUAL_ENV="$LOCAL/venv" PATH="$WORK/node/current/bin:$LOCAL/venv/bin:$PATH" PYTHONNOUSERSITE=1 PYTHONIOENCODING=utf-8
python -c "import sys; assert sys.prefix == '$LOCAL/venv', sys.prefix; print('python', sys.executable)"
node -v
cd "$REPO/copilot"
python eval/hf_eval.py --replay-jun --suites all --out "$WORK/eval-preflight" ${EXTRA:-}
