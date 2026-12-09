#!/bin/bash
# 下载底座模型（只用 CPU）：ssh explorer 'sbatch --export=ALL,MODEL=Qwen/Qwen3.5-4B' < copilot/train/slurm/download_model.sbatch
# 先下到这台机器的本地盘 /tmp，再打成一个 tar 存到 /scratch（共享盘写小文件慢、写一个大文件正常）。
# 训练作业开始时把这个 tar 解到 GPU 机器的 /tmp。要先有容器 nps-train.sif（build_image.sbatch）。
#SBATCH --job-name=nps-model-download
#SBATCH --account=csye7374.202710
#SBATCH --partition=short
#SBATCH --cpus-per-task=4
#SBATCH --mem=16G
#SBATCH --time=02:00:00
#SBATCH --output=/scratch/%u/qwen-work/%x-%j.out

set -euo pipefail
MODEL=${MODEL:-Qwen/Qwen3.5-4B}
NAME=$(basename "$MODEL")
WORK=/scratch/$USER/qwen-work
LOCAL=/tmp/$USER-model-$SLURM_JOB_ID
mkdir -p "$LOCAL/$NAME" "$WORK/models"
trap 'rm -rf "$LOCAL"' EXIT
export HF_HOME="$LOCAL/hf"
hostname
time apptainer exec "$WORK/nps-train.sif" python3 -c "
from huggingface_hub import snapshot_download
snapshot_download('$MODEL', local_dir='$LOCAL/$NAME', allow_patterns=['*.json', '*.safetensors', '*.txt', '*.model', '*.jinja', 'LICENSE*'])
"
du -sh "$LOCAL/$NAME"; ls "$LOCAL/$NAME"
time tar cf "$WORK/models/$NAME.tar" -C "$LOCAL" "$NAME"
ls -lh "$WORK/models/$NAME.tar"
