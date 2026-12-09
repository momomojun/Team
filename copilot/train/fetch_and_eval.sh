#!/bin/bash
# 在自己电脑上（Git Bash / macOS / Linux）：从集群下载压好的 GGUF → 装进本机 Ollama → 跑评测 → 卸载模型。
#   bash copilot/train/fetch_and_eval.sh <RUN> <Ollama 里的名字> [Modelfile]
#   比如：bash copilot/train/fetch_and_eval.sh qwen35-4b-v2-intake-12522299 qwen35-4b-nps-intake-v2
# 要先有：~/.ssh/config 里的 Host explorer（见 README 第 1 节）、本机 Ollama 开着（默认 11434 端口）、pip install -e "copilot[dev,api]"。
# 模型文件下载到 copilot/train/models/（不提交）。评测的录音写到 copilot/eval/recordings/<名字>-<题目>.jsonl。
# 用量：每个模型约 520 次本机调用，不花钱；4B 约 1 小时，35B 约 2–3 小时。
set -uo pipefail
RUN=${1:?要 RUN，比如 qwen35-4b-v2-intake-12522299}
M=${2:?要模型名，比如 qwen35-4b-nps-intake-v2}
HERE=$(cd "$(dirname "$0")" && pwd)
MODELFILE=${3:-$HERE/ollama/Modelfile.qwen35-4b}
QUANT=${QUANT:-q4_k_m}
F=$RUN-$QUANT.gguf
DIR=$HERE/models
mkdir -p "$DIR" && cd "$DIR" || exit 1
# 集群上的路径按自己的用户名拼（不写死谁的用户名）
REMOTE=$(ssh explorer 'echo /scratch/$USER/qwen-work/export') || exit 1
scp -q "explorer:$REMOTE/$F.sha256" . || { echo "集群上没有 $F.sha256：量化作业做完了吗？"; exit 1; }
# 集群的 sftp 大约每传 1 GB 就会断一次（12-09 量的），scp 断了只能从头来。
# 所以用 sftp 的 reget（断点续传）一直重试，直到 sha256 对上为止
for i in $(seq 1 80); do
  sftp -q -o ServerAliveInterval=15 explorer <<< "reget $REMOTE/$F $F" >/dev/null 2>&1
  sha256sum -c --status "$F.sha256" && break
  echo "第 $i 次断了，已下载 $(stat -c %s "$F" 2>/dev/null || echo 0) 字节，接着下"; sleep 5
done
sha256sum -c "$F.sha256" || { echo "下载 80 次还不完整"; exit 1; }
sed "s|^FROM .*|FROM ./$F|" "$MODELFILE" > "Modelfile.$M"
ollama create "$M" -f "Modelfile.$M" || exit 1

cd "$HERE/.." || exit 1   # copilot/
export PYTHONIOENCODING=utf-8 COPILOT_PROVIDER=ollama COPILOT_MODEL=$M
export OLLAMA_HOST_URL=${OLLAMA_HOST_URL:-http://127.0.0.1:11434}
echo "=== hard-v3（10 段没见过的长对话） $(date +%H:%M)"
python eval/conversation.py --cases eval/cases/conversation-hard-v3.jsonl --record 2>&1 | tail -20
echo "=== compare-v1（30 段中英对照） $(date +%H:%M)"
python eval/compare_models.py --models "ollama:$M" 2>&1 | tail -25
for C in intake-v1 holdout-v1 holdout-v2 regional-v1; do
  echo "=== $C（单句理解） $(date +%H:%M)"
  python eval/run.py --cases "eval/cases/$C.jsonl" --record --plan 2>&1 | tail -15
done
# 用完马上从显存里卸掉，不占着电脑
curl -s "$OLLAMA_HOST_URL/api/generate" -d "{\"model\":\"$M\",\"keep_alive\":0}" >/dev/null
echo "做完了 $(date +%H:%M)"
