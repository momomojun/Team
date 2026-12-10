# 12-09：在学校集群上给 Qwen4 35B-A3B 挂 LoRA（Jun 的第二版数据），在集群上直接评测（分支 `eval/qwen4-hf-cluster`）

## 为什么做

- O103：本地的三种模型都训一下试试。Qwen4 35B-A3B 用 #156 的第二版数据（只学 Intake），和 Jun 的 4B 比。
- 要求：不压成 Q4、不放回 Ollama，直接在集群上用 Transformers + PEFT 比原版和微调版，推理设置一样；用 Jun 的题和打分。

## 做了什么

- **训练**（H200，作业 12541556）：
  - bf16 底座 104 GB 整个放在一张卡上；
  - LoRA rank 16，40 层都挂（全注意力 10 层 + Gated DeltaNet 30 层）；
  - 1 遍 713 步，训练 56 分钟；
  - 验证损失 0.0022，显存最高 132.6 / 139.8 GiB。
- **单句 Intake 四套**（作业 12546033，34 分钟）：
  - 原版 147/152 → 微调版 150/152；
  - 去掉撞短语的题 130/134 → 132/134；
  - 多对 3 题（日期段、跨月、错别字后确认），没有变差的；
  - 题太少，p ≈ 0.25，还不能说一定更好。
- **撞短语**：查出第二版训练数据里有 26 个短语原样出现在评测题里（`eval/leaked-phrases-v2.json`），每套都报“全部”和“去掉撞上的”两种分。
- **CPU 预检**（作业 12547505）：回放 Jun 12-08 的 Qwen4 录音，六套分数和 Jun 记的一模一样，说明集群上的打分、资料和行程引擎（Node 24）没走样。
- **核对了 Jun 的推理设置**：评测请求里是温度 0、种子 42，盖过 Modelfile 里的温度 1。
- **存储测速**：`/scratch` 比计算节点的 `/tmp` 快 4–9 倍，模型直接从 `/scratch` 加载。
- **训练完接着评测**：`train_lora.py --eval-after`，`train_qwen4.sbatch` 默认打开，同一个进程、同一次 GPU 排队。

## 卡住的地方：多轮评测太慢

- hard-v3 + compare-v1 的 GPU 评测，GPU 利用率 0–4%，20 分钟后取消。
- **两次短诊断**（作业 12548188、12548418）：
  - 每次调用记长度、生成多少、用时、每秒 token 数、阶段；
  - 监控 CPU 和 GPU；
  - 抓 Python 栈，加 `torch.profiler`。
- **找到的原因**：
  - 90% 的 CPU 时间在 PyTorch 的 cuDNN 注意力（`aten::_cudnn_attention_forward`）；
  - 每遇到一个这个进程没见过的序列长度，就在 CPU 上忙约 0.86 秒；
  - 见过的长度每步只要 0.08 秒；
  - 不是 Triton 重新编译。
- **profiler 的开销**：被测的调用慢约 5%，写表格一共约 21 分钟，诊断作业因此到了时限。

## 改了什么

- `copilot/eval/hf_eval.py`：
  - 集群上的评测：原版、微调版，单句四套 + hard-v3、compare-v1；
  - 三种撞短语的看法；
  - 按阶段对比（dispatcher、intake、qa、writer）；
  - CPU 预检 `--replay-jun`；
  - 每次调用的记录，`--stack-sample`、`--profile-calls` 诊断开关；
  - 回放和 `--limit` 试跑不再录音（12-09 盖掉过原版的录音）。
- `copilot/eval/leaked-phrases-v2.json`：撞短语表。
- `copilot/train/train_lora.py`：
  - `--eval-after`；
  - 默认挂两种注意力的投影；
  - 每步记显存和损失，加载后检查有没有参数不在 GPU 上；
  - 训练参数名在加载模型前检查。
- `copilot/train/slurm/`：
  - `train_qwen4.sbatch` 改成 venv 解到本地盘、记显存、默认 `--eval-after`；
  - 新加 `setup_qwen4`、`fix_torch_cu128`、`prefetch_kernels`、`validate_data`、`bench_storage`、`eval_qwen4_hf`、`eval_preflight`。
- `copilot/train/results/`：训练记录、单句四套的报告、CPU 预检的汇总。
- 微调版的四份录音（`copilot/eval/recordings/qwen4-intake-v2-hf*.jsonl`）。

## 没做完的

- **hard-v3、compare-v1 的原版 vs 微调版**：
  - 先关掉 cuDNN 注意力（`torch.backends.cuda.enable_cudnn_sdp(False)`），用 2+2 题的短作业看速度和输出；
  - 再跑完整的两套。
- **如果 Intake 以外的阶段变差了**：再试只在 Intake 时挂 LoRA。
- **原版 HF 的录音**：被 CPU 预检盖掉了（已修）。原版的每轮输出还在 `train/results/qwen4-intake-v2/reports/` 里；下次完整评测会重新录。
- **集群上的旧文件**（坏掉的 Node 解压目录、诊断输出）：清理前先问仓库主人。
