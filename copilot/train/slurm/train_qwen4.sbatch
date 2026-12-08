#!/bin/bash
# 在 Explorer 上训练：sbatch copilot/train/slurm/train_qwen4.sbatch
# 已核对（2026-12-07，rc-docs.northeastern.edu）：gpu 分区不用审批，一个作业 1 张 GPU、最长 8 小时；H200 用 --gres=gpu:h200:1。
# 没核对、要按 RC 文档或问 rchelp@northeastern.edu 改的：内存上限、CPU 数、放模型和数据的目录（WORK）、Python 的 module 名。
#SBATCH --job-name=qwen4-intake-lora
#SBATCH --partition=gpu
#SBATCH --gres=gpu:h200:1
#SBATCH --time=08:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=256G
#SBATCH --output=%x-%j.out

set -euo pipefail
# 放模型（bf16 约 114 GB）、数据、检查点的地方：家目录一般放不下，换成你的大容量目录
WORK=${WORK:-$HOME/qwen4-work}
REPO=${REPO:-$HOME/Team}
mkdir -p "$WORK"
export HF_HOME="$WORK/hf"
# 第一次：python -m venv "$WORK/venv" && "$WORK/venv/bin/python" -m pip install -r "$REPO/copilot/train/requirements.txt"
source "$WORK/venv/bin/activate"
nvidia-smi
cd "$REPO/copilot/train"
# 先试 20 步：sbatch --export=ALL,EXTRA="--max-steps 20" ...；时限到了：EXTRA="--resume"
python train_lora.py --data "$REPO/copilot/train/data" --out "$WORK/runs/qwen4-intake" ${EXTRA:-}
