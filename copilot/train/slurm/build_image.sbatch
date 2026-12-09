#!/bin/bash
# 构建训练用的容器（只用 CPU，十几到几十分钟）：ssh explorer 'sbatch' < copilot/train/slurm/build_image.sbatch
# 配方和 copilot/train/apptainer/nps-train.def 一样（下面原样抄了一份，这样不用先把文件传到共享盘上）。
#SBATCH --job-name=nps-train-image
#SBATCH --account=csye7374.202710
#SBATCH --partition=short
#SBATCH --cpus-per-task=8
#SBATCH --mem=32G
#SBATCH --time=02:00:00
#SBATCH --output=/scratch/%u/qwen-work/%x-%j.out

set -euo pipefail
WORK=/scratch/$USER/qwen-work
LOCAL=/tmp/$USER-image-$SLURM_JOB_ID
mkdir -p "$LOCAL/tmp" "$LOCAL/cache"
trap 'rm -rf "$LOCAL"' EXIT
# 解压镜像、装包都在本机的 /tmp 里做（写小文件快），最后只往共享盘拷一个 .sif
export APPTAINER_TMPDIR="$LOCAL/tmp" APPTAINER_CACHEDIR="$LOCAL/cache"
cat > "$LOCAL/nps-train.def" <<'EOF'
Bootstrap: docker
From: pytorch/pytorch:2.14.1-cuda12.6-cudnn9-runtime

%post
    # 这个镜像的 PyTorch 装在系统的 Python 3.12 里（不是 conda）。系统 Python 默认不让 pip 装包（PEP 668），
    # 在容器里打开是正常做法，不影响集群本身。先确认找得到 torch，找不到马上停
    python3 -c "import torch; print('base torch', torch.__version__)"
    python3 -m pip install --break-system-packages --no-cache-dir transformers accelerate peft datasets bitsandbytes huggingface_hub

%test
    python3 -c "import torch, transformers, peft, accelerate; print('torch', torch.__version__, 'cuda', torch.version.cuda, '| transformers', transformers.__version__, '| peft', peft.__version__)"
EOF
hostname
time apptainer build --fakeroot "$LOCAL/nps-train.sif" "$LOCAL/nps-train.def"
ls -lh "$LOCAL/nps-train.sif"
time cp "$LOCAL/nps-train.sif" "$WORK/nps-train.sif"
apptainer exec "$WORK/nps-train.sif" python3 -m pip list 2>/dev/null | grep -i -E '^(torch|transformers|peft|accelerate|bitsandbytes|datasets) '
