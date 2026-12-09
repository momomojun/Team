#!/bin/bash
# 小模型对照：给 Qwen3.5 4B 做同样的 Intake LoRA，和 Qwen4 35B 的比。
#   ssh explorer 'sbatch' < copilot/train/slurm/train_qwen35_4b.sbatch
#   试 20 步：ssh explorer 'sbatch --export=ALL,EXTRA="--max-steps 20"' < ...；看模型结构：EXTRA="--inspect"
# 事先要有（都在 /scratch/$USER/qwen-work）：
#   nps-train.sif（build_image.sbatch 建的容器）、models/Qwen3.5-4B.tar（download_model.sbatch 下的）、
#   nps-train-bundle.tar.gz（本机打的包：train_lora.py 和 make_data.py 造的 data/）。
# 共享盘写小文件很慢（12-08 量的），所以解包、训练、存检查点都在 GPU 机器的本地盘 /tmp，最后打成一个 tar 存回 /scratch/…/runs。
# 4B 的 bf16 权重约 9 GB，LoRA 训练 20–30 GB 显存，一张 A100 足够（H200 排得到也行，把 a100 换成 h200）。
# 不用 V100 和 courses-gpu 的 P100：都不支持 bf16。
#SBATCH --job-name=qwen35-4b-intake-lora
#SBATCH --account=csye7374.202710
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100:1
#SBATCH --time=04:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=64G
#SBATCH --output=/scratch/%u/qwen-work/%x-%j.out

set -euo pipefail
NAME=Qwen3.5-4B
WORK=/scratch/$USER/qwen-work
LOCAL=/tmp/$USER-train-$SLURM_JOB_ID
TAG=${TAG:-qwen35-4b}
OUT=$LOCAL/runs/$TAG-intake
mkdir -p "$LOCAL" "$WORK/runs"
save() {
  # 不管训练成没成功（包括时间到了被停掉），都把输出存回共享盘，再清掉本地盘
  if [ -d "$LOCAL/runs" ]; then tar cf "$WORK/runs/$TAG-intake-$SLURM_JOB_ID.tar" -C "$LOCAL" runs; fi
  rm -rf "$LOCAL"
}
trap save EXIT
hostname; nvidia-smi
time tar xf "$WORK/models/$NAME.tar" -C "$LOCAL"
# BUNDLE：本机打的包（train_lora.py、merge_lora.py、data/）；12-09 起用第二版数据 nps-train-bundle-v2.tar.gz
tar xzf "$WORK/${BUNDLE:-nps-train-bundle-v2.tar.gz}" -C "$LOCAL"
cat "$LOCAL/data/manifest.json"
# 所有缓存都放本地盘。Qwen3.5 的线性注意力用 transformers 从 Hugging Face 下的加速程序（Triton），第一次要现场编译；
# 编译结果默认写家目录（共享盘），12-09 试跑因此在第 0 步卡了 24 分钟。放本地盘后编译约 2 分钟，之后长度 2048 一次前向+反向 0.43 秒（A100 80GB）
export HF_HOME="$LOCAL/hf" TRITON_CACHE_DIR="$LOCAL/triton" XDG_CACHE_HOME="$LOCAL/cache" TORCHINDUCTOR_CACHE_DIR="$LOCAL/inductor"
cd "$LOCAL"
# LoRA 挂哪些层（12-09 在 A100 上 --inspect 看的）：文字部分 32 层里 24 层是线性注意力（linear_attn）、8 层是普通注意力（self_attn），
# 只挂 q/k/v/o 就只挂到 8 层，所以线性注意力的 in_proj_qkv、in_proj_z、out_proj 和每层的 MLP 也挂上。
# 这些名字只在文字部分出现（视觉部分叫 qkv、proj、linear_fc1/2），不会挂到看图的那半边。in_proj_a/b 很小，不挂。
TARGETS=${TARGETS:-q_proj,k_proj,v_proj,o_proj,in_proj_qkv,in_proj_z,out_proj,gate_proj,up_proj,down_proj}
# EXTRA 里有逗号时别用 sbatch --export 传（会被拆开）：在 shell 里 export EXTRA=... 再 sbatch
apptainer exec --nv "$WORK/nps-train.sif" python3 train_lora.py --model "$LOCAL/$NAME" --data "$LOCAL/data" \
  --out "$OUT" --batch 8 --accum 2 --targets "$TARGETS" --epochs "${EPOCHS:-1}" ${EXTRA:-}
