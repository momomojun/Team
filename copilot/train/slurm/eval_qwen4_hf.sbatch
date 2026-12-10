#!/bin/bash
# 在集群上用 Transformers + PEFT 评测（原版 + 微调版，同一次加载）。默认四套单句理解；
# 多轮长对话 EXTRA="... --suites hard-v3,compare-v1" 要 Node 24（$WORK/node/current）和 Jun 的 src/ scripts/ tests/。不要 Ollama、GGUF。
#   sbatch --chdir=$WORK/logs --export=ALL,WORK=...,REPO=...,HF_HUB_OFFLINE=1,EXTRA="--adapter <runs/.../adapter>" copilot/train/slurm/eval_qwen4_hf.sbatch
#SBATCH --job-name=qwen4-eval-hf
#SBATCH --partition=gpu
#SBATCH --gres=gpu:h200:1
#SBATCH --time=04:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=128G
#SBATCH --output=%x-%j.out

set -euo pipefail
LOGDIR=${LOGDIR:-$PWD}
WORK=${WORK:-$HOME/qwen4-work}
REPO=${REPO:-$HOME/Team}
export HF_HOME="$WORK/hf"
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
tar xzf "$WORK/venv.tar.gz" -C "$LOCAL"
module load anaconda3/2024.06
export VIRTUAL_ENV="$LOCAL/venv" PATH="$LOCAL/venv/bin:$PATH" PYTHONNOUSERSITE=1 PYTHONIOENCODING=utf-8
python -c "import sys; assert sys.prefix == '$LOCAL/venv', sys.prefix; print('python', sys.executable)"
nvidia-smi
# GPU：显存和利用率，SMI_INTERVAL 秒一次（诊断时设 2）；CPU：评测进程的 CPU%、线程数、内存，5 秒一次
nvidia-smi --query-gpu=timestamp,memory.used,memory.total,utilization.gpu,clocks.sm,power.draw --format=csv -l ${SMI_INTERVAL:-15} > "$LOGDIR/gpu-mem-$SLURM_JOB_ID.csv" &
SMI=$!
( while sleep 5; do P=$(pgrep -u "$USER" -f eval/hf_eval.py | head -1); [ -n "$P" ] && echo "$(date +%T),$(ps -o pcpu=,nlwp=,rss= -p $P | tr -s ' ' ',')"; done ) > "$LOGDIR/cpu-$SLURM_JOB_ID.csv" &
CPUMON=$!
trap 'kill $SMI $CPUMON 2>/dev/null; rm -rf "$LOCAL"' EXIT
python -c "import torch, transformers, os; print('torch', torch.__version__, 'threads', torch.get_num_threads(), 'transformers', transformers.__version__, 'cpus', os.sched_getaffinity(0).__len__())"
[ -d "$REPO/copilot" ] || { echo "REPO=$REPO 下面没有 copilot/：提交时要 --export=...,REPO=/scratch/.../Team"; exit 1; }
# 行程引擎（多轮对话要）：Node 24 放在 $WORK/node/current
[ -x "$WORK/node/current/bin/node" ] && export PATH="$WORK/node/current/bin:$PATH"
cd "$REPO/copilot"
python eval/hf_eval.py --out "$WORK/eval-hf" ${EXTRA:-}
