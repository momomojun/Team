#!/bin/bash
# 把训好的 LoRA 合进 Qwen3.5 4B、转成 GGUF（f16），之后下载回本机用 Ollama 量化成 Q4_K_M。只用 CPU。
#   ssh explorer 'RUN=qwen35-4b-intake-<作业号> sbatch' < copilot/train/slurm/export_qwen35_4b.sbatch
# 输入：/scratch/$USER/qwen-work 里的 models/Qwen3.5-4B.tar、runs/$RUN.tar、nps-train-bundle.tar.gz（里面有 merge_lora.py）
# 输出：export/$RUN-f16.gguf（约 8 GB）、export/$RUN-adapter.tar（LoRA 补丁和 train-info.json，几十 MB）、sha256
# llama.cpp 只下载源码包解到本地盘（不 git clone：共享盘写小文件慢），只用它的 convert_hf_to_gguf.py，不用编译。
#SBATCH --job-name=qwen35-4b-export
#SBATCH --account=csye7374.202710
#SBATCH --partition=short
#SBATCH --cpus-per-task=8
#SBATCH --mem=64G
#SBATCH --time=01:30:00
#SBATCH --output=/scratch/%u/qwen-work/%x-%j.out

set -euo pipefail
: "${RUN:?要设 RUN，比如 RUN=qwen35-4b-intake-12519603}"
NAME=${NAME:-Qwen3.5-4B}  # 35B 的：NAME=Qwen3.5-35B-A3B，再加 sbatch --mem=240G --time=04:00:00（合并要把整个模型放进内存）
WORK=/scratch/$USER/qwen-work
LOCAL=/tmp/$USER-export-$SLURM_JOB_ID
mkdir -p "$LOCAL" "$WORK/export"
trap 'rm -rf "$LOCAL"' EXIT
export HF_HOME="$LOCAL/hf" TRITON_CACHE_DIR="$LOCAL/triton" XDG_CACHE_HOME="$LOCAL/cache"
hostname; df -h /tmp | tail -1
tar xf "$WORK/models/$NAME.tar" -C "$LOCAL"
tar xf "$WORK/runs/$RUN.tar" -C "$LOCAL"
tar xzf "$WORK/${BUNDLE:-nps-train-bundle-v2.tar.gz}" -C "$LOCAL"
# tar 里只有一个训练输出目录（runs/<TAG>-intake），名字跟着 TAG 变
RUNDIR=$(ls -d "$LOCAL"/runs/*/ | head -1); RUNDIR=${RUNDIR%/}
ADAPTER=$RUNDIR/adapter
cat "$RUNDIR/train-info.json"
cd "$LOCAL"
time apptainer exec "$WORK/nps-train.sif" python3 merge_lora.py --base "$LOCAL/$NAME" --adapter "$ADAPTER" --out "$LOCAL/merged"
# 合并完原模型就用不着了，先删掉腾地方：35B 的原模型、合并后的模型、f16 GGUF 各约 67–70 GB，有的节点本地盘只有约 175 GB
rm -rf "$LOCAL/$NAME"
# llama.cpp 的源码包（只要转换脚本和 gguf-py）
curl -sSL https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/heads/master | tar xz -C "$LOCAL"
LCPP=$(ls -d "$LOCAL"/llama.cpp-*)
# 新版 llama.cpp 把各模型的转换代码放在 conversion/ 里（主脚本只剩入口），两处都找
grep -rl "Qwen3_5ForConditionalGeneration" "$LCPP/convert_hf_to_gguf.py" "$LCPP/conversion" || { echo "这版 llama.cpp 不认 Qwen3.5"; exit 1; }
# 转换脚本可能还要容器里没有的几个小包：装到本地盘，不动容器
apptainer exec "$WORK/nps-train.sif" python3 -m pip install -q --target "$LOCAL/pylib" pyyaml sentencepiece protobuf
time apptainer exec --bind "$WORK/export" --env PYTHONPATH="$LCPP/gguf-py:$LOCAL/pylib" "$WORK/nps-train.sif" \
  python3 "$LCPP/convert_hf_to_gguf.py" "$LOCAL/merged" --outtype f16 --outfile "$WORK/export/$RUN-f16.gguf.part"
# GGUF 直接写到共享盘（不再占本地盘、也省一次复制；容器默认看不到 /scratch，要 --bind），写完才改名，半截的文件不会被当成好的
mv "$WORK/export/$RUN-f16.gguf.part" "$WORK/export/$RUN-f16.gguf"
ls -lh "$WORK/export/$RUN-f16.gguf"
tar cf "$WORK/export/$RUN-adapter.tar" -C "$RUNDIR" adapter train-info.json
cd "$WORK/export" && sha256sum "$RUN-f16.gguf" "$RUN-adapter.tar" | tee "$RUN.sha256"
