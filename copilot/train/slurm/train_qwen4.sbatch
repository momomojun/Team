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
#SBATCH --mem=256G
#SBATCH --output=%x-%j.out

set -euo pipefail
# 放模型（bf16 约 114 GB）、数据、检查点的地方：家目录放不下，用 /scratch
WORK=${WORK:-/scratch/$USER/qwen4-work}
REPO=${REPO:-/scratch/$USER/Team}
mkdir -p "$WORK"
export HF_HOME="$WORK/hf"
module load python/3.13.5 cuda/12.8.0
# 第一次（在登录节点上）：module load python/3.13.5 && python -m venv "$WORK/venv" && "$WORK/venv/bin/python" -m pip install -r "$REPO/copilot/train/requirements.txt"
source "$WORK/venv/bin/activate"
nvidia-smi
cd "$REPO/copilot/train"
# 先试 20 步：sbatch --export=ALL,EXTRA="--max-steps 20" ...；时限到了：EXTRA="--resume"
python train_lora.py --data "$REPO/copilot/train/data" --out "$WORK/runs/qwen4-intake" ${EXTRA:-}
