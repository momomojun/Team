# 在学校集群上微调本机 Qwen4（准备中）

**English summary.** Plan for LoRA fine-tuning the local fallback model (Qwen4-35B-A3B) on Northeastern's Explorer cluster, one H200 GPU. The task is Intake: copying trip conditions verbatim out of one message into JSON. The data is generated from the site's park and airport catalog with templates, so every label is known by construction and no model labelling is needed. Any sentence that matches or closely resembles a sentence in `copilot/eval/cases/*.jsonl` is dropped, so the evals stay unseen. The steps are: get access, build the data, run `--inspect`, do a 20-step trial, train, merge, convert to GGUF, load into Ollama, then compare with the base model on the same evals. Nothing here has run on the cluster yet; facts not verified are marked.

12-07 仓库主人要“上学校集群训练本地 Qwen4，用一用学校的资源”。这里是准备好的东西和步骤，**还没在集群上跑过**。

## 先说清楚：能指望它变好多少

- 现在本机兜底用的 Qwen3.5 35B，Qwen4 是候选。单句理解这几组，没微调的 Qwen4 已经是开发集 24/25、没见过的 38/40 和 68/70、各地叫法 16/17（RESULTS.md 12-07）。长对话里的错，修代码以后三个模型都差不多满分。所以**微调 Intake 能提升的空间不大**。
- 值得量的是这几样：错的那几题会不会变对，JSON 格式会不会更稳，能不能换一个更短的提示词、让每次调用更快（现在本机一轮 9–11 秒）。
- 微调本身也是课程五个方向里的一个（计划书选了多智能体为主），做出来能演示一遍模型的生命周期：造数据、训练、评测、发版、回滚。

## 1. 开集群账号（只做一次）

- 集群叫 **Explorer**（Northeastern Research Computing）。学生开户要有一位**老师当担保人**（faculty sponsor），在 RC 网站上填申请表，写上担保人的名字。课程的老师也可以给整门课申请教室用的资源。
- **别用课程专用的 GPU 分区**（`courses-gpu`）：一个作业只有 12 GB 内存、最长 8 小时，装不下这个模型（bf16 的权重约 114 GB）。要用普通的 `gpu` 分区：不用审批，一个作业 1 张 GPU、最长 8 小时，可以指定 H200（140 GB 显存）。要多张 GPU 的 `multigpu` 分区得另外提工单申请。
- 登录：网页版 Open OnDemand（ood.explorer.northeastern.edu）；命令行的 ssh 地址、家目录和大容量目录的位置、容量，看 RC 文档或者问 rchelp@northeastern.edu（**没核对**）。

## 2. 造训练数据（本机或集群上都行，几秒钟）

```bash
python copilot/train/make_data.py --n 3000
```

- 写到 `copilot/train/data/`（不提交，同样的 `--seed` 每次一样）：`train.jsonl`、`val.jsonl`、`manifest.json`（条数、提示词版本、扔掉了多少条和评测题像的、文件的 sha256）。
- 每条是三段：system 是线上用的 Intake 提示词，user 是一句话，assistant 是要输出的 JSON。和 `providers.OllamaProvider` 发给模型的格式一样。
- 句子按网站的公园、机场目录拼（中英各半）：公园多半配它常用的机场，两座公园的只配常一起玩的；同行的人、节奏用普通人的说法（“我妈70多了”“nothing too crazy”）；约 8% 是什么条件都没有的提问（“能带狗吗”），教它别乱摘。
- **不碰评测题**：所有评测题里用户说过的话（657 句）都读进来，造出来的和其中任何一句一样，或者字符 5-gram 重合度 ≥ 0.5 的都扔掉。blind-v1、hard-v3 这些以后照样能当没见过的数据用。

## 3. 在集群上装环境、下模型

```bash
python -m venv $WORK/venv
$WORK/venv/bin/python -m pip install -r copilot/train/requirements.txt
```

- 模型：Hugging Face 上的 `Qwen/Qwen4-35B-A3B`（Apache-2.0）。总共约 57B 参数：35B 的主体（每次只用 3B）、20B 的 n-gram 嵌入、2B 的 MTP，bf16 约 114 GB，要放进大容量目录（`HF_HOME`）。
- 官方示例用 `AutoModelForMultimodalLM` 加载（它带视觉编码器），分词器要 `trust_remote_code=True`。`train_lora.py` 会按顺序试几种加载方式。

## 4. 先看模型、再试 20 步

```bash
python copilot/train/train_lora.py --inspect
```

- 列出模型里所有线性层的名字和个数。Qwen4 的层混着 Gated DeltaNet 和 Qwen Sparse Attention，注意力层的投影不一定叫 `q_proj`……，按列出来的改 `--targets`。默认不挂专家层：MoE 的专家常是合在一起的大张量，挂 LoRA 容易不支持（有人在 Qwen3.5 35B 上碰到过训好的 LoRA 在 vLLM 里加载不了）。
- 显存：Unsloth 给 Qwen3.5 35B-A3B 的数字是 bf16 LoRA 约 74 GB。Qwen4 多了 20B 的嵌入，bf16 底座本身就约 114 GB，一张 H200（140 GB）很紧；放不下就加 `--load-4bit`（QLoRA），但 4-bit 对专家层支不支持要试。
- 试跑：`sbatch --export=ALL,EXTRA="--max-steps 20" copilot/train/slurm/train_qwen4.sbatch`，看能不能跑起来、每步多久、显存多少，再估正式训练要多久。

## 5. 正式训练

```bash
sbatch copilot/train/slurm/train_qwen4.sbatch
```

- 默认 2 轮、LoRA rank 16、学习率 1e-4，只算 assistant 那段（JSON）的 loss；每 100 步存一次检查点、算一次验证集的 loss。
- 8 小时到了作业会被停掉：`EXTRA="--resume"` 再交一次，从最近的检查点接着训。
- 看进度：`squeue -u $USER`、作业目录里的 `qwen4-intake-lora-<作业号>.out`。

## 6. 放回本机 Ollama

1. 在集群上把 LoRA 合进底座（`peft` 的 `merge_and_unload()`），存成 bf16 的 safetensors。
2. 用 llama.cpp 的 `convert_hf_to_gguf.py` 转成 GGUF、`llama-quantize` 量化成 Q4_K_M（模型卡上写着 llama.cpp、Ollama 都支持这个架构）。
3. 下载回本机，写 Modelfile：`FROM ./qwen4-nps-intake-q4_K_M.gguf`，提示词模板照抄底座的（`ollama show qwen4:35b-a3b-q4_K_M --modelfile`），然后 `ollama create qwen4-nps-intake -f Modelfile`。
4. 文件约 20 GB，不提交进仓库；记下训练数据的 `manifest.json`、`train-info.json`（底座、参数），和模型文件的 sha256。

## 7. 评测：和没微调的 Qwen4 比

- 同一台电脑、同样的命令，把 `COPILOT_MODEL` 换成 `qwen4-nps-intake`，录单句理解的四组（开发集、两组没见过的、各地叫法）和 blind-v1，和 RESULTS.md 里没微调的 Qwen4 比：全对的题数、JSON 出错次数、每次调用多久。
- 多轮对话（hard-v1/v2/v3 等）也跑一遍，看别的步骤有没有被带坏：只训了 Intake，调度员、回答问题用的是同一个模型。
- 变好了才考虑换成兜底；成绩写进 RESULTS.md，CI 的门禁照旧回放 4B 的录音。

## 文件

| 文件 | 做什么 |
|---|---|
| `make_data.py` | 造 Intake 的训练数据，去掉和评测题像的 |
| `train_lora.py` | LoRA / QLoRA 训练；`--inspect` 看层名，`--max-steps` 试跑，`--resume` 接着训 |
| `slurm/train_qwen4.sbatch` | Explorer 上的作业脚本（gpu 分区、一张 H200、8 小时） |
| `requirements.txt` | 集群上要装的包 |

来源：Explorer 的 GPU 分区和课程分区按 rc-docs.northeastern.edu 的 GPU 概览、H200 快速入门、课程指南（2026-12-07 读的）；Qwen4 按 Hugging Face 上 `Qwen/Qwen4-35B-A3B` 的模型卡；显存按 Unsloth 的 Qwen3.5 微调文档。
