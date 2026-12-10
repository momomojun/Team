#!/bin/bash
# 35B 的 MoE（Qwen3.5-35B-A3B、Qwen4-35B-A3B）做同样的 Intake LoRA，一次只训一个：
#   ssh explorer 'cd /scratch/<用户名>/qwen-work && NAME=Qwen3.5-35B-A3B TAG=qwen35-35b sbatch train_moe_35b.sbatch'
#   看结构：EXTRA="--inspect"；试 20 步：EXTRA="--max-steps 20"（在 shell 里 export，别用 --export，逗号会被拆开）
# 事先要有：nps-train.sif、models/$NAME.tar（download_model.sbatch 下的）、nps-train-bundle.tar.gz。
# bf16 权重约 70 GB（Qwen4 的仓库 114 GB，多出来的是看图那半边），A100 80GB 不够训练要的余量，用一张 H200（141 GB）。
# 专家层在 transformers 5 里是合在一起的大张量（不是 nn.Linear），LoRA 挂不上；挂注意力、线性注意力和每层共用的那个专家（shared_expert）。
#SBATCH --job-name=moe-35b-intake-lora
#SBATCH --account=csye7374.202710
#SBATCH --partition=gpu
#SBATCH --gres=gpu:h200:1
#SBATCH --time=08:00:00
#SBATCH --cpus-per-task=16
#SBATCH --mem=192G
#SBATCH --output=/scratch/%u/qwen-work/%x-%j.out

set -euo pipefail
: "${NAME:?要 NAME，比如 Qwen3.5-35B-A3B}" "${TAG:?要 TAG，比如 qwen35-35b}"
WORK=/scratch/$USER/qwen-work
LOCAL=/tmp/$USER-train-$SLURM_JOB_ID
OUT=$LOCAL/runs/$TAG-intake
mkdir -p "$LOCAL" "$WORK/runs"
save() {
  if [ -d "$LOCAL/runs" ]; then tar cf "$WORK/runs/$TAG-intake-$SLURM_JOB_ID.tar" -C "$LOCAL" runs; fi
  rm -rf "$LOCAL"
}
trap save EXIT
hostname; nvidia-smi || true; df -h /tmp
time tar xf "$WORK/models/$NAME.tar" -C "$LOCAL"
# BUNDLE：本机打的包（train_lora.py、merge_lora.py、data/）；12-09 起用第二版数据 nps-train-bundle-v2.tar.gz
tar xzf "$WORK/${BUNDLE:-nps-train-bundle-v2.tar.gz}" -C "$LOCAL"
export HF_HOME="$LOCAL/hf" TRITON_CACHE_DIR="$LOCAL/triton" XDG_CACHE_HOME="$LOCAL/cache" TORCHINDUCTOR_CACHE_DIR="$LOCAL/inductor"
cd "$LOCAL"
TARGETS=${TARGETS:-q_proj,k_proj,v_proj,o_proj,in_proj_qkv,in_proj_z,out_proj,gate_proj,up_proj,down_proj}
apptainer exec --nv "$WORK/nps-train.sif" python3 train_lora.py --model "$LOCAL/$NAME" --data "$LOCAL/data" \
  --out "$OUT" --batch 4 --accum 4 --targets "$TARGETS" --epochs "${EPOCHS:-1}" ${EXTRA:-}
