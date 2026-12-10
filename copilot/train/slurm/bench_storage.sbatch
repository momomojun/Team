#!/bin/bash
# 量共享盘 /scratch 和节点本地盘 /tmp 读模型文件有多快（只用 CPU，不占 GPU）。决定以后要不要先把模型拷到 /tmp 再加载。
#   sbatch --chdir=$WORK/logs --export=ALL,WORK=... copilot/train/slurm/bench_storage.sbatch
# 注意：这是 CPU 节点的本地盘，H200 节点的本地盘可能不一样；页缓存会让重复读变快，所以每一项读的是不同的文件。
#SBATCH --job-name=qwen4-bench-storage
#SBATCH --partition=short
#SBATCH --time=01:00:00
#SBATCH --cpus-per-task=8
#SBATCH --mem=16G
#SBATCH --output=%x-%j.out

set -uo pipefail
WORK=${WORK:-$HOME/qwen4-work}
SNAP=$(ls -d "$WORK"/hf/hub/models--Qwen--Qwen4-35B-A3B/snapshots/*/ | head -1)
mapfile -t SHARDS < <(for f in "$SNAP"model-*.safetensors; do readlink -f "$f"; done)
LOCAL=${TMPDIR:-/tmp}/bench-$SLURM_JOB_ID
mkdir -p "$LOCAL"
trap 'rm -rf "$LOCAL"' EXIT
hostname; nproc; df -h /tmp "$WORK" | sed 's/^/  /'
echo "shards: ${#SHARDS[@]}, total $(du -cshL "${SHARDS[@]}" | tail -1)"
gb() { du -cbL "$@" | tail -1 | awk '{printf "%.1f", $1/1e9}'; }
rate() { awk -v b="$1" -v s="$2" 'BEGIN{printf "%.2f GB/s (%.1f GB in %.0f s)", b/s, b, s}'; }
timed() { local start=$(date +%s.%N); "$@"; local end=$(date +%s.%N); awk -v a="$start" -v b="$end" 'BEGIN{print b-a}'; }

# 1. /scratch，单线程顺序读（像逐个张量读一样一次一个文件）：shard 1-2
SET=("${SHARDS[@]:0:2}")
T=$(timed sh -c 'for f in "$@"; do dd if="$f" of=/dev/null bs=16M status=none; done' _ "${SET[@]}")
echo "1. /scratch 单线程读 ${#SET[@]} 个文件：$(rate "$(gb "${SET[@]}")" "$T")"

# 2. /scratch，8 个并行读：shard 3-18
SET=("${SHARDS[@]:2:16}")
T=$(timed sh -c 'printf "%s\n" "$@" | xargs -P 8 -I{} dd if={} of=/dev/null bs=16M status=none' _ "${SET[@]}")
echo "2. /scratch 8 路并行读 ${#SET[@]} 个文件：$(rate "$(gb "${SET[@]}")" "$T")"

# 3. 整个模型 8 路并行拷到本地盘（以后加载前要做的那一步）
T=$(timed sh -c 'printf "%s\n" "$@" | xargs -P 8 -I{} cp {} "'"$LOCAL"'"/' _ "${SHARDS[@]}")
echo "3. 整个模型 /scratch → /tmp 8 路并行拷贝：$(rate "$(gb "${SHARDS[@]}")" "$T")"

# 4. 从本地盘读回来（16G 内存上限，100 多 GB 的页缓存留不住，大部分是真读盘）
mapfile -t LOCALS < <(ls "$LOCAL"/*)
T=$(timed sh -c 'printf "%s\n" "$@" | xargs -P 8 -I{} dd if={} of=/dev/null bs=16M status=none' _ "${LOCALS[@]}")
echo "4. /tmp 8 路并行读整个模型：$(rate "$(gb "${LOCALS[@]}")" "$T")"
T=$(timed sh -c 'for f in "$@"; do dd if="$f" of=/dev/null bs=16M status=none; done' _ "${LOCALS[@]:0:2}")
echo "5. /tmp 单线程读 2 个文件：$(rate "$(gb "${LOCALS[@]:0:2}")" "$T")"

# 6. 解压 venv（每个作业开头都要做）：gzip 单线程
T=$(timed tar xzf "$WORK/venv.tar.gz" -C "$LOCAL")
echo "6. 解压 venv.tar.gz（gzip，单线程）：${T%.*} 秒"
command -v pigz >/dev/null && echo "   pigz 有：$(command -v pigz)" || echo "   没有 pigz"
command -v zstd >/dev/null && echo "   zstd 有：$(command -v zstd)" || echo "   没有 zstd"
