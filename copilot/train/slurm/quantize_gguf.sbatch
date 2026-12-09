#!/bin/bash
# 把导出的 f16 GGUF 压成 Q4_K_M（和 Ollama 上的原版 qwen3.5:4b-q4_K_M 一样的压法，对比才公平；也只要下载约三分之一）。
# Ollama 0.40 只能在导入 safetensors 时压缩，导入 GGUF 时不行（12-09 碰到），所以在集群上用 llama.cpp 的 llama-quantize 压。
#   ssh explorer 'cd /scratch/<用户名>/qwen-work && RUN=qwen35-4b-intake-12519603 sbatch quantize_gguf.sbatch'
#SBATCH --job-name=nps-quantize
#SBATCH --account=csye7374.202710
#SBATCH --partition=short
#SBATCH --cpus-per-task=16
#SBATCH --mem=32G
#SBATCH --time=02:00:00
#SBATCH --output=/scratch/%u/qwen-work/%x-%j.out

set -euo pipefail
: "${RUN:?要 RUN，比如 qwen35-4b-intake-12519603}"
QUANT=${QUANT:-Q4_K_M}
WORK=/scratch/$USER/qwen-work
LOCAL=/tmp/$USER-quant-$SLURM_JOB_ID
mkdir -p "$LOCAL"; trap 'rm -rf "$LOCAL"' EXIT
module load cmake/4.4.0 2>/dev/null || true
gcc --version | head -1; cmake --version | head -1
cd "$LOCAL"
curl -sL https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/heads/master | tar xz
cd llama.cpp-master
time cmake -B build -DGGML_NATIVE=OFF -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=OFF >/dev/null
time cmake --build build --target llama-quantize -j "$SLURM_CPUS_PER_TASK" >/dev/null
cp "$WORK/export/$RUN-f16.gguf" "$LOCAL/in.gguf"
OUTF="$RUN-$(echo "$QUANT" | tr 'A-Z' 'a-z').gguf"
time ./build/bin/llama-quantize "$LOCAL/in.gguf" "$LOCAL/$OUTF" "$QUANT" "$SLURM_CPUS_PER_TASK" | tail -5
cp "$LOCAL/$OUTF" "$WORK/export/"
cd "$WORK/export" && sha256sum "$OUTF" | tee "$OUTF.sha256"; ls -lh "$OUTF"
