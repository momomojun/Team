#!/bin/bash
# 在 Explorer 上训练：sbatch copilot/train/slurm/train_qwen4.sbatch
# 已核对（2026-12-07，rc-docs.northeastern.edu）：gpu 分区不用审批，一个作业 1 张 GPU、最长 8 小时；H200 用 --gres=gpu:h200:1。
# 12-08 登上去核对过：账户 csye7374.202710、大容量目录 /scratch/$USER、module python/3.13.5 和 cuda/12.8.0。
# 还没核对的：一个作业最多能要多少内存、多少 CPU。
#SBATCH --job-name=qwen4-intake-lora
#SBATCH --account=csye7374.202710
#SBATCH --partition=gpu
#SBATCH --gres=gpu:h200:1
#SBATCH --time=08:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=128G
#SBATCH --output=%x-%j.out

set -euo pipefail
# 作业开始时的目录（sbatch --chdir 指定的，一般是 logs/）：GPU 显存记录写在这里，和 .out 放一起
LOGDIR=${LOGDIR:-$PWD}
# 放模型（bf16 约 114 GB）、数据、检查点的地方：家目录放不下，用 /scratch
WORK=${WORK:-/scratch/$USER/qwen4-work}
REPO=${REPO:-/scratch/$USER/Team}
mkdir -p "$WORK"
export HF_HOME="$WORK/hf"
# venv 由 setup_qwen4.sbatch 打包成 $WORK/venv.tar.gz：共享存储写小文件很慢，解到本地盘再用
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
tar xzf "$WORK/venv.tar.gz" -C "$LOCAL"
module load anaconda3/2024.06
# venv 是在另一个目录建好再打包的：activate 脚本里写死了旧路径，不能 source，直接把本地的 bin 放到 PATH 最前面
export VIRTUAL_ENV="$LOCAL/venv" PATH="$LOCAL/venv/bin:$PATH" PYTHONNOUSERSITE=1 PYTHONIOENCODING=utf-8
python -c "import sys; assert sys.prefix == '$LOCAL/venv', sys.prefix; print('python', sys.executable)"
nvidia-smi
# 每 15 秒记一次整张卡的显存（含 CUDA 上下文，PyTorch 自己的计数看不到这部分），写进 logs
nvidia-smi --query-gpu=timestamp,memory.used,memory.total,utilization.gpu --format=csv -l 15 > "$LOGDIR/gpu-mem-$SLURM_JOB_ID.csv" &
SMI=$!
trap 'kill $SMI 2>/dev/null; rm -rf "$LOCAL"' EXIT
cd "$REPO/copilot/train"
# 默认训练完接着在同一个进程里评测（原版 vs 微调版，四套 Intake，底座只加载一次，结果在 <--out>/eval/）。
# 不要评测：EVAL_AFTER=0；试跑只评几题：EXTRA="--max-steps 20 --eval-limit 3"；时限到了：EXTRA="--resume"
# 时限：训练约 1 小时 + 评测约 1 小时 + 加载约 5-13 分钟，--time 别低于 3 小时
EVAL_FLAG=""
[ "${EVAL_AFTER:-1}" = "1" ] && EVAL_FLAG="--eval-after"
python train_lora.py --data "$REPO/copilot/train/data" --out "$WORK/runs/qwen4-intake" $EVAL_FLAG ${EXTRA:-}
