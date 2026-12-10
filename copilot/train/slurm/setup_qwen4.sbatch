#!/bin/bash
# 在 Explorer 上准备训练环境（只做一次）：装包、把 Qwen4-35B-A3B（bf16 约 114 GB）下到大容量目录。
#   sbatch -A <账号> --export=ALL,WORK=/scratch/$USER/qwen4,REPO=/scratch/$USER/qwen4/Team copilot/train/slurm/setup_qwen4.sbatch
# 只用 CPU、不占 GPU；断了再交一次会接着下（已经下好的文件不重下）。
#
# 12-08：共享存储（/home、/scratch）写小文件一个要 5–6 秒，直接在上面建 venv（几万个小文件）要好几天。
# 所以 venv 建在计算节点自己的本地盘（$TMPDIR 或 /tmp，很快），装好以后打成一个大文件 $WORK/venv.tar.gz；
# 训练作业开头把它解到本地盘再用（见 train_qwen4.sbatch）。模型是几十个大文件，直接下到 /scratch 没问题。
#SBATCH --job-name=qwen4-setup
#SBATCH --partition=short
#SBATCH --time=08:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --output=%x-%j.out

set -euo pipefail
WORK=${WORK:-/scratch/$USER/qwen4}
REPO=${REPO:-$WORK/Team}
MODEL=${MODEL:-Qwen/Qwen4-35B-A3B}
LOCAL=${TMPDIR:-/tmp}/qwen4-$SLURM_JOB_ID
mkdir -p "$WORK" "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
df -h "$LOCAL" | tail -1

# pip 的缓存也放本地盘（默认在 ~/.cache，一样慢）
export PIP_CACHE_DIR="$LOCAL/pip-cache"
export HF_HOME="$WORK/hf"

module load anaconda3/2024.06
python -m venv "$LOCAL/venv"
source "$LOCAL/venv/bin/activate"
python -m pip install -q -U pip
python -m pip install -q -U -r "$REPO/copilot/train/requirements.txt" "huggingface_hub[hf_xet]"
python - <<'EOF'
import torch, transformers, peft, accelerate, datasets
print("torch", torch.__version__, "cuda", torch.version.cuda)
print("transformers", transformers.__version__, "peft", peft.__version__, "accelerate", accelerate.__version__)
EOF
python -m pip freeze > "$WORK/requirements.lock.txt"

echo "打包 venv 到 $WORK/venv.tar.gz"
tar czf "$LOCAL/venv.tar.gz" -C "$LOCAL" venv
cp "$LOCAL/venv.tar.gz" "$WORK/venv.tar.gz"
ls -lh "$WORK/venv.tar.gz"

echo "下载 $MODEL 到 $HF_HOME"
python - <<EOF
from huggingface_hub import snapshot_download
path = snapshot_download("$MODEL", max_workers=8)
print("模型在", path)
EOF
du -sh "$HF_HOME"
echo "完成"
