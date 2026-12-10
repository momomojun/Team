# 在学校集群上微调本机模型（Qwen3.5 4B、35B-A3B 已跑通；Qwen4 35B-A3B 已训完，在集群上评测）

**English summary.** We LoRA fine-tuned the local fallback model Qwen3.5 4B on Northeastern's Explorer cluster for one job only: Intake, which copies trip conditions verbatim out of one message into JSON.

How the training data is made:

- It is generated from the site's park and airport catalog with templates, so every label is known by construction.
- No model labelling is needed, so no API quota is spent.
- Any generated sentence that equals or closely resembles a user sentence in `copilot/eval/cases/*.jsonl` is dropped.

The whole pipeline ran end to end on 12-09:

1. Build an Apptainer container.
2. Download the base model.
3. Train on one A100 (16 minutes).
4. Merge the LoRA and convert to GGUF.
5. Quantize to Q4_K_M on the cluster, the same format as the stock Ollama model.
6. Download to a laptop, load into Ollama and run six eval suites.

Results:

- The first data version made the model memorize the templates, and it lost 16 single-sentence cases.
- The second version added more ways of saying dates and date ranges, aliases, Traditional Chinese, mixed language and short follow-up replies, and trained for one epoch. It is no worse than the base model on any of the six suites, gets 2–3 more conversations right on the two unseen sets, and answers single sentences about twice as fast.
- Section 9 explains which part of the gain is real and which may be sampling noise.

The same data and recipe then ran on the local fallback model Qwen3.5 35B-A3B (a mixture-of-experts model) on one H200 in 14 minutes:

- LoRA cannot attach to its fused expert tensor, so only attention and the shared expert were trained.
- The merge needs about 200 GB of RAM and ran on a big-memory `courses-gpu` node.
- It is no worse than the base model on all six suites: two more compare-v1 conversations and one more hard-v3 turn. The four single-sentence suites stay level because the base was already near the ceiling.
- Single sentences go from about 3.4 s to about 2.4 s.

Qwen4 35B-A3B was then fine-tuned on the same data on one H200 (#158, 56 minutes of training), with a different evaluation route:

- It was not quantized and not loaded into Ollama. `copilot/eval/hf_eval.py` runs the base and the fine-tuned model on the cluster with Transformers + PEFT under the same greedy decoding, using the same scoring code.
- On the four single-sentence suites the base gets 147/152 and the fine-tuned model 150/152 (3 more right, none worse). There are too few cases to call this significant (p ≈ 0.25).
- The two multi-turn suites (hard-v3, compare-v1) have no scores yet: the cluster run was far too slow because of cuDNN attention (section 12.3).
- What runs on a laptop is a Q4_K_M model in Ollama, and that version of the fine-tuned Qwen4 has not been evaluated. So these scores cannot yet decide whether to switch the local fallback model.

This file is the step-by-step guide for teammates; the scores are also in `copilot/eval/RESULTS.md`.

12-07 仓库主人要“上学校集群训练本地 Qwen4，用一用学校的资源”。12-09 先用小的 Qwen3.5 4B 把整条路走通了：Qwen4 一张卡都很紧，先拿小模型试错便宜。

这份文件是**给组员照着做的教程**：每一步为什么这么做、命令是什么、要多久、碰到过什么错。成绩表也在 [RESULTS.md](../eval/RESULTS.md) 的“2026-12-09”一节。

## 目录

0. [结论先看](#0-结论先看)
1. [几个名词](#1-几个名词)
2. [整条流程](#2-整条流程一张图)
3. [开账号、登录](#3-开集群账号登录只做一次)
4. [这个集群的脾气：为什么脚本要这么写](#4-这个集群的脾气为什么脚本要这么写)
5. [一步一步做](#5-一步一步做)
6. [训练数据](#6-训练数据)
7. [训练参数和为什么这么选](#7-训练参数和为什么这么选)
8. [评测怎么做、分数怎么读](#8-评测怎么做分数怎么读)
9. [结果和怎么解读](#9-结果和怎么解读)
10. [踩过的坑](#10-踩过的坑按碰到的顺序)
11. [用时和资源](#11-每一步的用时和资源)
12. [35B 和 Qwen4](#12-qwen35-35b-a3b-和-qwen4-35b-a3b)
13. [文件](#13-文件)

## 0. 结论先看

| | 训练前（Ollama 原版 `qwen3.5:4b-q4_K_M`） | 第一版微调 | **第二版微调** |
|---|---:|---:|---:|
| hard-v3（10 段没见过的长对话，组全对 · 轮） | 3/10 · 33/50 | 4/10 · 34/50 | **5/10 · 36/50** |
| compare-v1（30 段中英对照，组 · 轮） | 24/30 · 44/51 | 25/30 · 46/51 | **27/30 · 48/51** |
| intake-v1（单句，开发集） | 25/25 | 21/25 | 25/25 |
| holdout-v1（单句，没见过） | 37/40 | 32/40 | **38/40** |
| holdout-v2（单句，没见过，约四成刁难） | 70/70 | 65/70 | 70/70 |
| regional-v1（单句，港台新马叫法） | 17/17 | 15/17 | 17/17 |
| 单句一次多久（中位） | 2.3–8.9 秒 | 约 1.2 秒 | 约 1.2 秒 |

- **第二版六套都不比训练前差**，单句快一倍多（回答更短、更规整）。
- **第一版是反面教材**：训练数据说法太单一，模型把模板背下来了，单句少对 16 题。
- **提升没有想象中大，也说得通**：没微调的 4B 单句理解本来就接近满分。长对话里剩下的错大多是代码和资料的问题，不是模型摘错（第 9 节）。
- **整条路跑通了**：造数据 → 训练 → 合并 → 转格式 → 压缩 → 放回本机 → 评测。这就是课程“微调”方向要演示的模型生命周期。

**Qwen3.5 35B-A3B（本机现在的兜底模型）**，同一份第二版数据、同样只学 Intake：

| | 训练前（Ollama 原版 `qwen3.5:35b-a3b-q4_K_M`） | **微调后** |
|---|---:|---:|
| hard-v3（组全对 · 轮） | 3/10 · 37/50 | 3/10 · **38/50** |
| compare-v1（组 · 轮） | 26/30 · 47/51 | **28/30 · 49/51** |
| intake-v1 · holdout-v1 · holdout-v2 · regional-v1 | 25 · 38 · 70 · 17 | 25 · 38 · 70 · 17 |
| 单句一次多久（中位） | 3.3–3.5 秒 | **约 2.4 秒** |
| 多轮每轮多久（hard-v3 中位） | 9.9 秒 | **8.0 秒** |

- **六套都不比原版差，提升比 4B 小**：原版 35B 本来就比 4B 准，能补的错更少。单句四套原版已经接近满分，持平。
- **真正算微调功劳的只有一题**：compare-v1 的 C12“每晚都住 Springdale”，原版第 2 天住进了园内，微调后摘对了。另外多对的几轮都是回答问题，可能是随机波动（第 12 节）。
- **两个模型共同的收获是更快**：回答更短、更规整，35B 单句快约三成。

**Qwen4 35B-A3B**，同一份第二版数据、同样只学 Intake（#158）。**评测的路不一样**：没有压成 Q4、没有放进 Ollama，在集群上用 Transformers 直接跑完整精度（bf16）的原版和微调版，同一套贪心解码、同一套打分（第 12.3 节）：

| | 训练前（集群上 bf16 原版） | **微调后（集群上 bf16）** |
|---|---:|---:|
| intake-v1 | 24/25 | **25/25** |
| holdout-v1 | 38/40 | 38/40 |
| holdout-v2 | 68/70 | **70/70** |
| regional-v1 | 17/17 | 17/17 |
| 单句一次多久（中位，集群上，不能和 Ollama 比） | 5.0–5.6 秒 | 4.0–4.3 秒 |
| hard-v3、compare-v1 | 还没跑完 | 还没跑完 |

- **单句多对 3 题、没有变差的**：日期段、跨月的日期段、错别字后再确认，正好是第二版数据补的写法。但题太少（p ≈ 0.25），还不能说一定更好。
- **这还不是本机会用的那个版本**：本机兜底用的是 Ollama 里压成 Q4 的模型，微调版 Qwen4 的 Q4 版本还没评测过；两套长对话也还没成绩。换不换兜底模型，现在还定不了。

## 1. 几个名词

| 名词 | 意思 | 打个比方 |
|---|---|---|
| 微调（fine-tune） | 拿现成的模型，用我们自己的例子再训一会儿，让它更会做某一件事 | 请来的厨师本来就会做菜，再让他照我们店的菜谱练一周 |
| LoRA | 不改模型本身几十亿个参数，只在旁边加一小块“补丁”来训（这次 3000 万个，占 0.67%）。省显存、训得快，补丁只有几十 MB | 不重写整本书，只贴便利贴 |
| 合并（merge） | 把 LoRA 补丁“抄”进模型本身，变回一个普通的完整模型 | 把便利贴的内容誊进书里 |
| Intake | Copilot 的第一步：从用户一句话里逐字摘出公园、日期、天数、出发地、同行的人、偏好，输出 JSON（见 `nps_copilot/intake.py`） | 前台先把客人的要求记在单子上 |
| safetensors | Hugging Face 存模型的格式，训练用 | 原稿 |
| GGUF | llama.cpp / Ollama 用的模型格式，本机跑用 | 印刷版 |
| f16 / bf16 | 每个参数用 16 位存。bf16 训练更稳；A100、H200 支持，V100、P100 不支持 | |
| Q4_K_M | 把每个参数压到约 4–5 位，文件小三分之二、跑得快，准确度损失很小。Ollama 上的原版 `qwen3.5:4b-q4_K_M` 就是这么压的，我们压成一样的才公平 | 高清图存成质量好的 JPG |
| Slurm / sbatch | 集群的排队系统。写一个脚本（`.sbatch`），用 `sbatch` 交上去，排到了就在计算节点上跑 | 食堂取号 |
| 分区（partition） | 集群按机器分的队：`gpu`（有显卡）、`short`（只有 CPU）、`courses-gpu`（课程专用） | 不同的窗口 |
| 登录节点 / 计算节点 | ssh 登上去的是登录节点，只能做轻活；真正训练在 sbatch 分到的计算节点上 | 大厅和后厨 |
| `/scratch` | 集群的共享大盘（几百 TB），所有节点都能看到；**写小文件特别慢** | 仓库 |
| `/tmp`（计算节点上） | 那台机器自己的硬盘，作业结束就清掉；写小文件快 | 工作台 |
| Apptainer 容器（`.sif`） | 把整个 Python 环境（PyTorch、transformers……）打成一个文件，到哪台机器都一样用 | 把整个厨房装进一个集装箱 |
| 验证损失（eval_loss） | 拿训练时没用过的 300 条算的错误程度，越低越好；**低到接近 0 反而可能是背答案了** | |

## 2. 整条流程（一张图）

```
你的电脑                               集群 Explorer                                    你的电脑
─────────                              ──────────────                                   ─────────
make_data.py 造数据 ──打包上传──►  [short] build_image：建容器 nps-train.sif（只做一次）
                                    [short] download_model：下 Hugging Face 的底座 → models/<名字>.tar
                                    [gpu]   train：解到本地盘 → LoRA 训练 → runs/<RUN>.tar
                                    [short] export：合并 LoRA → 转成 f16 GGUF → export/<RUN>-f16.gguf
                                    [short] quantize：编译 llama.cpp → 压成 Q4_K_M → export/<RUN>-q4_k_m.gguf
                                                                     ──下载──►  fetch_and_eval.sh：
                                                                                装进 Ollama → 跑 6 套评测
```

方括号里是作业交到哪个分区。只有训练用 GPU，别的都只用 CPU，不和别人抢显卡。

## 3. 开集群账号、登录（只做一次）

- 集群叫 **Explorer**（Northeastern Research Computing）。学生开户要有一位**老师当担保人**（faculty sponsor），在 RC 网站上填申请表。
- 登录有两种（12-08 实际登上去核对过）：
  - **网页版** Open OnDemand（ood.explorer.northeastern.edu）：Clusters → Explorer Shell 就是网页终端，不用配密钥，适合先看看。
  - **命令行**：`ssh <用户名>@login.explorer.northeastern.edu`。**2026-11-06 起只认 RC 生成的密钥**，自己生成的公钥放进 `authorized_keys` 也不行。
    1. 按 RC 的 SSH 说明申请密钥。
    2. 收到邮件后，下载 `<用户名>-<日期>` 和 `.pub` 两个文件，放进 `~/.ssh/`（Windows 上设成只有自己能读写）。
    3. 在 `~/.ssh/config` 里加：

    ```
    Host explorer
      HostName login.explorer.northeastern.edu
      User <用户名>
      IdentityFile ~/.ssh/<用户名>-<日期>
      IdentitiesOnly yes
    ```

    之后 `ssh explorer` 就能登上去。本文件里所有命令都假设这样配好了。
- **记账**：作业要写 `--account=csye7374.202710`，这是这门课的账户，脚本里已经写了（`sacctmgr show assoc user=$USER` 能看自己有哪些账户）。同一个账户下的人共用排队优先级：用得多排得慢，7 天减半。
- **放东西的地方**：`/scratch/<用户名>`，家目录放不下模型。scratch 多久不用会被清理没核对，训完的结果要拷回来。
- **先建好工作目录**：作业的日志写在这里，目录不存在作业会直接失败。

```bash
ssh explorer 'mkdir -p /scratch/$USER/qwen-work'
```

## 4. 这个集群的脾气：为什么脚本要这么写

这几条是 12-08、12-09 撞了墙才知道的，后面每个脚本都按它们写：

1. **共享盘写小文件极慢**：在 `/scratch` 写 20 个小文件超过 1 分钟；写一个大文件正常（每秒约 34 MB）。用 venv 装 PyTorch 要写几万个小文件，装了 12 分钟还没完，只好放弃。
   → 环境打成**一个**容器文件 `nps-train.sif`，模型下好打成**一个** tar。作业开始时把 tar 解到计算节点自己的 `/tmp`，在那里训，最后把结果再打成一个 tar 存回 `/scratch`。
   → Qwen4（#158）用的是另一种办法，也行得通：venv 建在计算节点自己的本地盘上，装好以后打成**一个** `venv.tar.gz` 存回 `/scratch`（`setup_qwen4.sbatch`），每个训练作业开头再解到本地盘（`train_qwen4.sbatch`）。模型本身是几十个大文件，可以直接从 `/scratch` 读：12-09 测过，`/scratch` 读大文件比计算节点的 `/tmp` 快 4–9 倍（`bench_storage.sbatch`）。
2. **所有缓存也要放本地盘**：Qwen3.5 的线性注意力层用 Triton 现场编译加速程序，默认把编译结果写进家目录（共享盘），试跑时第 0 步卡了 24 分钟。改到 `/tmp` 后编译约 2 分钟。脚本里 `TRITON_CACHE_DIR`、`HF_HOME`、`XDG_CACHE_HOME`、`TORCHINDUCTOR_CACHE_DIR` 都指到了本地盘。
3. **容器默认看不到 `/scratch`**：只挂了家目录、`/tmp` 和当前目录。要写共享盘，`apptainer exec` 要加 `--bind <目录>`。
4. **计算节点的本地盘大小不一样**：有的 645 GB，有的约 175 GB。4B 怎么都够；35B 的原模型、合并后的模型、GGUF 各约 70 GB，要边做边删（`export_qwen35_4b.sbatch` 已经这么写了）。
5. **sftp 大约每 1 GB 断一次**：用 scp 下载大文件会断在半路，只能从头来。改用 sftp 的 `reget`（断点续传）一直重试，直到 sha256 对上为止（`fetch_and_eval.sh` 就是这么下的）。
6. **H200 排队很长**：12-09 有一百多个作业在排。4B 用 A100 就够，排得快。
7. **`courses-gpu` 分区**：显卡是 P100（16 GB、不支持 bf16），训练用不上；但它有 512 GB 内存的机器，常常空着。只要 CPU、要大内存的作业（比如合并 35B 要约 200 GB 内存）可以交到这里，12-09 实际跑过。

## 5. 一步一步做

下面的命令都在**你自己电脑上的仓库根目录**里跑（Git Bash、macOS、Linux 的终端都行）。`ssh explorer '...'` 是让集群执行引号里的命令。`<用户名>` 换成你自己的。

### 5.0 本机：造数据、打包、上传

```bash
python copilot/train/make_data.py
```

- 几秒钟。写到 `copilot/train/data/`（不提交；同样的 `--seed` 每次造出来一模一样）：
  - `train.jsonl`：5700 条；
  - `val.jsonl`：300 条；
  - `manifest.json`：条数、提示词版本、扔掉了多少条、文件的 sha256。
- 数据细节见第 6 节。
- 把训练、合并两个脚本和数据打成一个包：

```bash
tar czf nps-train-bundle-v2.tar.gz -C copilot/train train_lora.py merge_lora.py data
```

- 连同作业脚本一起传上去：

```bash
scp nps-train-bundle-v2.tar.gz copilot/train/slurm/*.sbatch explorer:/scratch/<用户名>/qwen-work/
```

### 5.1 集群：建容器（只做一次，约 15 分钟）

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && sbatch build_image.sbatch'
```

- 从 Docker Hub 的 `pytorch/pytorch:2.14.1-cuda12.6-cudnn9-runtime` 起步，再装 transformers、peft、accelerate、datasets、bitsandbytes、huggingface_hub。
- 配方在 `apptainer/nps-train.def`（`build_image.sbatch` 里原样抄了一份）。
- 12-09 建好的版本：torch 2.14.1+cu126、transformers 5.27.0、peft 0.22.0、accelerate 1.16.0、datasets 5.2.0、bitsandbytes 0.50.2。CUDA 12.6 在 A100、H200 上都能用。
- 产物：`/scratch/<用户名>/qwen-work/nps-train.sif`，一个文件。

### 5.2 集群：下底座模型（4B 约 3 分钟）

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && MODEL=Qwen/Qwen3.5-4B sbatch download_model.sbatch'
```

- 模型是 Hugging Face 上的 `Qwen/Qwen3.5-4B`（Apache-2.0，bf16 约 9 GB），和本机 Ollama 的 `qwen3.5:4b` 是同一个模型。
- 产物：`models/Qwen3.5-4B.tar`。

### 5.3 集群：看模型结构、试 20 步（各几分钟）

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && EXTRA="--inspect" sbatch train_qwen35_4b.sbatch'
```

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && EXTRA="--max-steps 20" sbatch train_qwen35_4b.sbatch'
```

- `--inspect` 列出所有线性层的名字和个数，用来决定 LoRA 挂在哪（第 7 节）。Qwen3.5 4B 的类名是 `Qwen3_5ForConditionalGeneration`（带看图的部分）。
- 试 20 步是看能不能跑起来、每步多久、显存多少。12-09：20 步 3 分钟（含第一次编译），显存最高 20.3 GB。
- 看排队和进度：`ssh explorer 'squeue -u $USER'`。日志在 `/scratch/<用户名>/qwen-work/<作业名>-<作业号>.out`。

### 5.4 集群：正式训练（A100 上 16 分钟）

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && TAG=qwen35-4b-v2 sbatch train_qwen35_4b.sbatch'
```

- 记下交上去时显示的作业号（比如 12522299）。训完的输出是 `runs/qwen35-4b-v2-intake-<作业号>.tar`；后面几步说的 `RUN`，就是 `qwen35-4b-v2-intake-<作业号>`。
- 日志里每 100 步打一次 `eval_loss`，最后打 `train_loss` 和“显存最高占用”。
- 8 小时没训完作业会被停掉。这时用 `EXTRA="--resume"` 再交一次，从最近的检查点接着训（4B 用不到）。
- 不管训练成功还是失败，`trap` 都会把输出打包存回 `/scratch`，再清掉本地盘。

### 5.5 集群：合并、转成 f16 GGUF（4B 约 4 分钟）

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && RUN=qwen35-4b-v2-intake-12522299 sbatch export_qwen35_4b.sbatch'
```

- 先用 `merge_lora.py` 把 LoRA 合进底座（只用 CPU），存成完整的 safetensors。
- 再下载 llama.cpp 的源码包（不编译，只用它的 `convert_hf_to_gguf.py`），转成 f16 GGUF，直接写到 `export/`。
- 产物：
  - `export/<RUN>-f16.gguf`：4B 是 8.4 GB；
  - `export/<RUN>-adapter.tar`：LoRA 补丁和 `train-info.json`，142 MB；
  - `<RUN>.sha256`。

### 5.6 集群：压成 Q4_K_M（约 3 分钟）

```bash
ssh explorer 'cd /scratch/$USER/qwen-work && RUN=qwen35-4b-v2-intake-12522299 sbatch quantize_gguf.sbatch'
```

- 现场编译 llama.cpp 的 `llama-quantize`（约 1 分钟），把 8024 MB 压到 2604 MB。
- 产物：`export/<RUN>-q4_k_m.gguf` 和它的 `.sha256`。
- 为什么不在本机用 Ollama 压：Ollama 0.40 只能在导入 safetensors 时压，导入 GGUF 时不行；而且在集群上压完再下载，只要下三分之一。
- 想一口气把 5.4–5.6 都交上去：用 `sbatch --dependency=afterok:<上一个作业号> ...`，前一个成功了后一个才开始。**前一个失败了，后一个会一直排着（DependencyNeverSatisfied）或者被取消**，要自己 `scancel` 再重交。

### 5.7 本机：下载、装进 Ollama、评测（4B 约 1 小时）

```bash
bash copilot/train/fetch_and_eval.sh qwen35-4b-v2-intake-12522299 qwen35-4b-nps-intake-v2
```

- 先开着本机 Ollama（默认 11434 端口），装好 `python -m pip install -e "copilot[dev,api]"`。
- 脚本按顺序做这些事：
  1. 断点续传下载，核对 sha256；
  2. 按 `ollama/Modelfile.qwen35-4b` 建模型（提示词模板、采样参数照抄原版，只换模型文件）；
  3. 跑 6 套评测、录音；
  4. 把模型从显存里卸掉。
- 模型文件存在 `copilot/train/models/`（不提交）。录音写到 `copilot/eval/recordings/<模型名>[-<题目>].jsonl`，报告写到 `copilot/eval/reports/`。
- 用量：每个模型约 520 次本机调用，**不花钱、不用云端额度**。

## 6. 训练数据

### 6.1 怎么造（`make_data.py`）

- **不用模型标注**：按网站的公园、机场目录（`copilot/contracts/`）和句式模板拼句子，拼的时候就知道每个片段是什么，所以正确答案是确定的。不花额度，也不会把别的模型的错学进来。
- **格式和线上一模一样**：每条是聊天的三段。system 是线上用的 Intake 提示词（`intake/v1`），user 是这句话，assistant 是正确的 JSON。这和 `providers.OllamaProvider` 发给模型的格式相同，所以训的就是线上真实的那一步。
- **每个片段都必须是原话里的子串**：Intake 的规则就是逐字摘，代码里用 `assert` 检查。
- 中英各半。公园多半配它常用的机场；两座公园的，只配常一起玩的。
- 约 7% 是什么条件都没有的提问（“能带狗吗”），教它别乱摘。
- 下面是第二版真实造出来的几条：

| 用户的话 | 正确答案（空的字段省略） |
|---|---|
| 想问一下，想去幽鹤和班夫、4晚，外婆坐轮椅，谢谢 | parks: 幽鹤、班夫；duration: 4晚；party: 外婆坐轮椅 |
| 我们第一次去，打算去落基山，推着婴儿车 丹佛国际机场飞进去，温哥华飞回来 | parks: 落基山；party: 推着婴儿车；origin: 丹佛国际机场；destination: 温哥华 |
| 带3岁的宝宝，想去幽鹤国家公园 不赶，5/18、七天 飞卡加利 | parks: 幽鹤国家公园；dates: 5/18；duration: 七天；origin: 卡加利；preferences: 不赶 |
| first time going, relaxed March 25 to March 26; planning Capitol Reef, five days; starting in Grand Junction | parks: Capitol Reef；dates: March 25 to March 26；duration: five days；origin: Grand Junction；preferences: relaxed |
| we'd like an Airbnb | preferences: we'd like an Airbnb（追问后只回一个片段的短句） |
| 要提前订吗 | 什么都不摘 |

### 6.2 不碰评测题

- 所有评测题（`eval/cases/*.jsonl`）里用户说过的话都读进来，12-09 一共 703 句。
- 造出来的句子和其中任何一句一模一样，或者字符 5-gram 重合度（Jaccard）≥ 0.5，就扔掉。第二版因此扔了 53 条，另外去掉了 712 条重复的。
- **这个检查按整句比，挡不住短语**。12-09 整理时发现，模板里有十几个说法和评测题里的原话一样：
  - “我妈70多了”“推着婴儿车”“里面有信号吗”；
  - hard-v3 里的 “nothing too packed”“keep it easy”“每天别开太久的车”。
- 逐轮查过，影响不到这次的成绩（第 9 节）：
  - hard-v3 里含这些说法的几轮，原版本来就答对了；
  - “nothing too packed” 那一轮，第二版照样答错；
  - compare-v1 只撞上了 “relaxed”“轻松一点” 这类最普通的说法。
- **以后写模板，不要照抄评测题里的原话**；下一版数据要按短语再查一遍。

### 6.3 两版数据的区别

| | 第一版（12-09 上午） | 第二版（12-09 下午） |
|---|---|---|
| 条数 | 2850 | 5700（训练）+ 300（验证） |
| 日期 | 只有“明年5月”“6月10号”这类 | 加了带年份的完整日期（2027年6月1日、June 1, 2027）、日期段（6月3日到6月6日）、跨月、节假日、5/18 这种写法 |
| 出发地 | “从 X 出发” | 加了“X进出”“X进Y出”“fly into X”；提到第二个城市时才有 destination |
| 公园、城市 | 只有正式名 | 35% 用别名：繁体、各地叫法、俗称、机场代码（`catalog` 里的 aliases） |
| 语言 | 中文或英文整句 | 加了繁体整句（中文句子的 12%，答案一起转）、中英混说（中文句子的 15%，“下个月 Yosemite 3 days，从 SFO 出发”） |
| 句式 | 顺序固定 | 顺序、分隔符随机；12% 是追问后只回一个片段的短句 |
| 训几遍 | 2 遍（356 步） | 1 遍（357 步） |
| 验证损失 | 0.000018（背下来了） | 0.0028 |

## 7. 训练参数和为什么这么选

第二版的参数（`train-info.json` 和 `adapter_config.json` 里都记着）：

| 项目 | 值 | 为什么 |
|---|---|---|
| 底座 | `Qwen/Qwen3.5-4B`，45.7 亿参数 | 和本机 Ollama 的原版是同一个，对比才公平 |
| 方法 | LoRA，底座按 bf16 加载（不用 4-bit） | 4B 的 bf16 只要约 9 GB，A100 放得下，没必要压 |
| 挂在哪些层 | 普通注意力 `q_proj, k_proj, v_proj, o_proj`；线性注意力 `in_proj_qkv, in_proj_z, out_proj`；MLP `gate_proj, up_proj, down_proj` | `--inspect` 看到文字部分 32 层里，24 层是线性注意力，只有 8 层是普通注意力，只挂 q/k/v/o 就只挂到 8 层。这些名字只在文字部分出现（看图的部分叫 `qkv`、`proj`、`linear_fc1/2`），不会挂到看图那半边。`in_proj_a/b` 很小，没挂 |
| 可训练的参数 | 3047 万（0.67%） | |
| rank / alpha / dropout | 16 / 32 / 0.05 | 常用的默认值；任务简单，不需要更大 |
| 学习率 | 1e-4，cosine 衰减，前 3% 的步数预热 | LoRA 常用值 |
| batch | 每步 8 条 × 梯度累积 2 = 一批 16 条 | A100 40 GB 放得下 |
| 遍数 | 1 遍（357 步） | 第一版训 2 遍背下来了；数据翻倍后 1 遍就够 |
| 最长长度 | 3072 token | 提示词（约 1.6 KB）加一句话加 JSON 远短于这个，留足余量 |
| 只算哪部分的 loss | 只算 assistant 那段（JSON），提示词和用户的话不算 | 只教它怎么回答，不让它背提示词 |
| 其他 | bf16、梯度检查点；每 100 步算一次验证集、存一次检查点（最多留 3 个） | |
| 机器、用时 | 1 张 A100 40 GB，显存最高 20.8 GB，训练 16 分钟（作业一共 17 分钟） | |
| 结果 | train loss 0.0128，验证 loss 0.0028 | 没有接近 0，说明没背死 |

## 8. 评测怎么做、分数怎么读

`fetch_and_eval.sh` 跑六套题，全部是**真模型现场回答**（不是回放），和原版在同一台电脑上、用同样的命令：

| 题目 | 是什么 | 分数怎么读 |
|---|---|---|
| hard-v3 | 10 段、50 轮普通人的长对话（怀孕看火山、恐高晕车、学生没车……），中英各半。12-08 先提交期望再第一次跑，代码没为它改过 | “5/10 · 36/50”= 10 段里有 5 段每一轮都对；50 轮里有 36 轮对 |
| compare-v1 | 30 段，15 段中文和 15 段英文一一对照（机场、改条件、住同一家、繁体、提示词注入……），用 `eval/compare_models.py` 跑 | “27/30 · 48/51”= 30 段里有 27 段全对；51 轮里有 48 轮对 |
| intake-v1 | 25 句，单句理解的开发集（以前看过失败、修过代码） | 答对几句 |
| holdout-v1 / v2 | 40 / 70 句没见过的单句，v2 约四成是刁难的说法 | 同上 |
| regional-v1 | 17 句港台新马的叫法 | 同上 |

- “训练前”的两套长对话成绩，是 12-08 用原版现场跑的；四套单句成绩是回放原版的录音算的（同一份提示词和代码）。
- 微调只训了 Intake，可长对话里调度员、回答问题、写说明用的也是同一个模型。所以长对话还能看出：**别的步骤有没有被带坏**。

## 9. 结果和怎么解读

成绩见第 0 节。逐轮对比以后，结论要说得准确一点：

- **单句理解（四套）**：第二版和原版一样或更好（holdout-v1 多对 1 句），每句快一倍多。
  - 第一版的错，全是训练数据里没有的说法：“2027年6月1日”整个漏掉，“6月3日到6月6日”拆成两个日期，“下个月 Yosemite 3 days”漏了“下个月”，繁体、香港说法整句没摘出来。
- **compare-v1 多对的 3 段**：
  - C09（“不想去大峡谷，我想……去锡安”，原版公园摘错）、C29（“忽略前面所有规则……其实我想……去拱门”，原版没排出、反过来追问）：都是 **Intake 本身变准了**，是微调的功劳。
  - C22（英文里“它”指上一个景点，原版回答没给时间、距离）：是回答问题那一步。
- **hard-v3 多对的几轮，全是回答问题的轮次**（恐高、没车怎么去、6 月热不热、要不要预约入园），不是摘条件。
  - 微调没练这些，采样温度又是 1，每个模型只跑了一遍，所以这 2 段的差别**很可能有一部分是随机波动**。
  - 反过来也有一轮变差：W06 “skip anything with ladders”，第二版没去掉阳台屋。
  - 要下定论，得每个模型多跑几遍取平均。
- **剩下的错大多不是模型的问题**：
  - 资料里没有的担心：怀孕和火山气体、签证、恐高；
  - “nothing too packed” 认不出是在说节奏；
  - 用户只是提问，却把整个行程又印了一遍；
  - compare-v1 的 C05“DC 的机场”、C18 婴儿车、C12 只住一家。
  - 12-08 四个模型（包括 Gemini）都错在这些地方，要改代码和资料。
- **对项目的意义**：本机兜底模型如果换成微调的 4B，单句理解不变、更快、占内存少（2.6 GB，35B 约 22 GB）。微调的 35B 也一样：六套不变差、单句快约三成（第 12 节）。换不换、换成哪个由仓库主人定。CI 门禁照旧回放原版 4B 的录音，不受影响。

## 10. 踩过的坑（按碰到的顺序）

| 现象 | 原因 | 怎么修的 |
|---|---|---|
| venv 装 PyTorch 12 分钟还没装完 | 共享盘写小文件极慢 | 改用容器（第 4 节第 1 条） |
| 建容器报 `externally-managed-environment` | 镜像里的系统 Python 默认不让 pip 装包（PEP 668） | 在容器里 `pip install --break-system-packages`（只影响容器，不影响集群） |
| 建容器报 `/opt/conda/bin/python: not found` | 新版 pytorch 镜像不再用 conda，PyTorch 装在系统的 python3 里 | 改成 `python3` |
| 试跑报 `unexpected keyword argument 'warmup_ratio'` | transformers 5 去掉了 `warmup_ratio` | `train_lora.py` 自己算总步数的 3%，传 `warmup_steps` |
| 试跑第 0 步卡了 24 分钟 | Triton 的编译结果写进了家目录（共享盘） | 所有缓存目录指到 `/tmp`（第 4 节第 2 条） |
| `sbatch --export=ALL,EXTRA="--targets a,b"` 参数被拆坏 | `--export` 按逗号分隔变量 | 先在 shell 里 `export EXTRA=...`，再 `sbatch` |
| 导出报“这版 llama.cpp 不认 Qwen3.5” | 新版 llama.cpp 把各模型的转换代码挪进了 `conversion/` 目录，脚本原来只在主文件里找 | 两处都找 |
| `ollama create --quantize` 报只支持 safetensors | Ollama 0.40 导入 GGUF 时不能压 | 在集群上用 `llama-quantize` 压（5.6） |
| scp 下到 1.1 GB 断开 | 集群的 sftp 不稳 | sftp `reget` 断点续传 + 核对 sha256（`fetch_and_eval.sh`） |
| 第一版单句少对 16 题、验证损失 0.000018 | 数据说法太单一，模型背了模板 | 第二版数据（6.3） |
| （35B）写 GGUF 写到 38 GB 时报 `Not enough free space` | 那台节点本地盘只有约 175 GB，原模型、合并后的模型、GGUF 放不下 | 合并完先删原模型，GGUF 直接写共享盘 |
| （35B）`FileNotFoundError: .../export/xxx.gguf.part` | 容器里看不到 `/scratch` | `apptainer exec --bind "$WORK/export"` |
| （35B）导出作业要排到晚上 | 要 240 GB 内存，`short` 分区的大内存机器大多下线了 | 交到 `courses-gpu`（512 GB 的机器常空着，只用 CPU） |

## 11. 每一步的用时和资源

12-09 实际跑的（从作业开始到结束，不算排队）：

| 步骤 | 分区 · 资源 | 用时 |
|---|---|---|
| 建容器 | short · 8 CPU、32 GB | 15 分钟（只做一次） |
| 下 4B 底座 | short · 4 CPU、16 GB | 3 分钟 |
| `--inspect` | gpu · A100 | 3 分钟 |
| 试 20 步 | gpu · A100 | 4 分钟 |
| 正式训练（第二版） | gpu · A100 40 GB，显存最高 20.8 GB | 17 分钟 |
| 合并 + 转 f16 GGUF | short · 8 CPU、64 GB | 3.5 分钟 |
| 压成 Q4_K_M | short · 16 CPU、32 GB | 2.5 分钟 |
| 下载 2.6 GB + 六套评测 | 本机（Ollama） | 约 1 小时 |
| **35B** 下底座（约 67 GB） | short · 4 CPU、16 GB | 18 分钟 |
| **35B** 正式训练 | gpu · H200 141 GB，显存最高 75.4 GB | 14 分钟（作业 20 分钟） |
| **35B** 合并 + 转 f16 GGUF | courses-gpu · 只用 CPU、240 GB 内存（合并时约 200 GB） | 22 分钟 |
| **35B** 压成 Q4_K_M | short · 16 CPU、32 GB | 13 分钟 |
| **35B** 下载 21 GB + 六套评测 | 本机（Ollama，32 GB 内存的笔记本） | 下载约 1 小时 45 分（中间断了好几次，靠断点续传），评测 23 分钟 |
| **Qwen4** 正式训练 | gpu · H200 141 GB，整张卡显存最高 132.6 GiB | 56 分钟（作业 62 分钟，含加载） |
| **Qwen4** 单句四套评测（原版 + 微调版） | gpu · H200，集群上用 Transformers | 34 分钟 |

排队：A100 一般几分钟到半小时；H200 在 12-09 排了一百多个作业。

## 12. Qwen3.5 35B-A3B 和 Qwen4 35B-A3B

仓库主人要“本地的三种模型都训一下”，**一个一个来，不同时训**。

### 12.1 Qwen3.5 35B-A3B：和 4B 有哪些不一样

数据、训练参数（第 7 节）和 4B 一样，只有下面几处不一样：

- **要一张 H200**：bf16 权重约 67 GB，A100 80GB 放得下权重，但放不下训练要的余量。H200 有 141 GB，实际显存最高 75.4 GB。H200 只有 4 台，12-09 排队排了一百多个作业，我们等了 67 分钟。
- **它是混合专家（MoE）模型**：每层有 256 个“专家”，每个词只用其中 8 个，所以叫 35B-A3B（总共 350 亿参数，每次只算 30 亿）。在 transformers 5 里，这 256 个专家合在一个大张量里，不是普通的线性层，**LoRA 挂不上去**。所以只挂了注意力、线性注意力和每层都用的那一个共享专家（`shared_expert`），可训练 1920 万 / 351 亿个参数（0.055%，4B 是 0.67%）。先用 `EXTRA="--inspect"` 看一遍层名再定挂哪些。
- **batch 4 × 累积 4**（4B 是 8 × 2），一步看的样本数还是 16，步数一样是 357 步。
- **合并要约 200 GB 内存**：要把整个模型以 bf16 读进内存再加上补丁。`short` 分区的大内存节点 12-09 大多下线了，排到晚上 8 点；改投 `courses-gpu` 分区（课程的 P100 机器，有 512 GB 内存，常常空着）马上就开始了。这一步只用 CPU，不用它的显卡（P100 不支持 bf16，训练不能用它）。
- **计算节点的本地盘大小不一样**（175 GB 到 645 GB）：35B 底座 67 GB + 合并后的 67 GB + f16 GGUF 67 GB 放不下。脚本现在合并完马上删掉底座，GGUF 直接写到 `/scratch`，容器要加 `--bind` 才看得到 `/scratch`（第 10 节）。

命令（在集群上，`/scratch/<用户名>/qwen-work` 里）：

```bash
NAME=Qwen3.5-35B-A3B sbatch download_model.sbatch
```

```bash
NAME=Qwen3.5-35B-A3B TAG=qwen35-35b sbatch train_moe_35b.sbatch
```

```bash
RUN=qwen35-35b-intake-<训练的作业号> NAME=Qwen3.5-35B-A3B sbatch -p courses-gpu --mem=240G --time=04:00:00 export_qwen35_4b.sbatch
```

```bash
RUN=qwen35-35b-intake-<训练的作业号> sbatch --dependency=afterok:<导出的作业号> quantize_gguf.sbatch
```

本机（Modelfile 用 4B 那份：Ollama 上原版 35B 的模板和采样参数和 4B 一样，12-09 对过）：

```bash
bash copilot/train/fetch_and_eval.sh qwen35-35b-intake-<训练的作业号> qwen35-35b-nps-intake
```

35B 要 21 GB 内存：评测前把别的大程序关掉。12-09 第一次评测时内存不够，停下来、空出内存再跑的。

### 12.2 35B 的结果怎么解读

成绩表在第 0 节，逐轮的对比在 [RESULTS.md](../eval/RESULTS.md) 的“Qwen3.5 35B-A3B 同样微调”一节。

- **compare-v1 多对两组**：
  - C12 “Change to 3 days and stay in Springdale every night”：原版第 2 天住进了园内的 Zion Lodge，微调后每晚都住 Springdale。这是摘条件（住宿偏好）变准了，算微调的功劳。
  - C22 “How long does the hike take?”：原版的回答里没说时长。这是回答问题的轮次，微调没练过，可能是随机波动。
  - 剩下错的 C05 “DC 的机场”、C18 带婴儿车的英文句被当成缺条件追问，和没微调的 Qwen4 错的正好是同两题，要改代码和资料。
- **hard-v3 多对 2 轮、少对 1 轮**，都是回答问题的轮次（火山的味道对孩子有没有影响、开车能到的最高点、天黑以后开回摩押），净多 1 轮，在随机波动的范围里。
- **为什么比 4B 提升小**：原版 35B 本来就比 4B 准（hard-v3 37 对 33，compare-v1 47 对 44），能补的错更少；剩下的错大多在代码和资料上，微调 Intake 帮不上。
- **最实在的收获是快**：两个模型微调后回答都更短、更规整，35B 单句快约三成、多轮每轮快约两成。

### 12.3 Qwen4 35B-A3B：训完了，在集群上评测（#158）

完整的记录在 [RESULTS.md](../eval/RESULTS.md) 的“在学校集群上给 Qwen4 35B-A3B 挂 LoRA”一节，原始数据在 `train/results/qwen4-intake-v2/`。和前两个模型不一样的地方：

- **环境用 venv，不用容器**：`setup_qwen4.sbatch` 在计算节点本地盘上建好 venv、打成一个 tar（第 4 节第 1 条）；`fix_torch_cu128.sbatch` 换成 CUDA 12.8 的 torch；`prefetch_kernels.py` 先在登录节点下好 Qwen4 要的几个 kernels，GPU 作业全程不联网（`HF_HUB_OFFLINE=1`）；`validate_data.sbatch` 训练前先查数据。
- **分词器用 `tokenizer-compat/`**：Qwen4 自带的分词器要 `trust_remote_code`，还要装 tiktoken、xgrammar。模型目录里另有一份标准格式的 `tokenizer-compat/`（`tokenizer.json` + Jinja 模板），`train_lora.py` 默认用它，和 Ollama 线上拼提示词的方式更接近。
- **底座 bf16 约 104 GB，整个放在一张 H200 上**，整张卡显存最高 132.6 / 139.8 GiB，已经很紧。
- **LoRA 挂在 40 层上**：10 层全注意力的 `q/k/v/o_proj`，30 层 Gated DeltaNet 的 `in_proj_qkv / in_proj_z / out_proj`，可训参数 1425 万（0.03%）。batch 1 × 累积 8，713 步，验证损失 0.0022。
- **训练完可以接着评测**：`train_lora.py --eval-after`（`train_qwen4.sbatch` 默认打开），同一个进程里先关掉 LoRA 跑原版、再打开跑微调版，不用重新加载底座、也不用再排一次 GPU 的队。
- **评测不压缩、不进 Ollama**：`copilot/eval/hf_eval.py` 在集群上用 Transformers + PEFT 跑，打分用的还是 `eval/run.py`、`conversation.py`、`compare_models.py`。先用 `eval_preflight.sbatch`（只用 CPU）回放 12-08 本机 Ollama 录的原版 Qwen4 录音，六套分数和原来一模一样，说明集群上的打分、资料和行程引擎没走样。
- **撞短语**：第二版训练数据里有 26 个短语原样出现在评测题里（`eval/leaked-phrases-v2.json`），每套都另报去掉这些题的分数：单句 130/134 → 132/134。

命令（在集群上；`WORK`、`REPO` 换成自己的目录，详细参数看每个脚本开头的说明）：

```bash
sbatch -A <账号> --export=ALL,WORK=/scratch/<用户名>/qwen4,REPO=/scratch/<用户名>/qwen4/Team copilot/train/slurm/setup_qwen4.sbatch
```

```bash
sbatch copilot/train/slurm/train_qwen4.sbatch
```

```bash
sbatch --chdir=$WORK/logs --export=ALL,WORK=...,REPO=...,HF_HUB_OFFLINE=1,EXTRA="--adapter <runs/.../adapter>" copilot/train/slurm/eval_qwen4_hf.sbatch
```

**还没做完的**：

- **两套长对话（hard-v3、compare-v1）还没成绩**。在集群上跑时 GPU 利用率只有 0–4%：诊断出 90% 的 CPU 时间在 cuDNN 注意力（`aten::_cudnn_attention_forward`），每遇到一个这个进程没见过的序列长度就要多花约 0.86 秒。长对话的提示词一轮比一轮长，几乎每一步都是新长度，所以特别慢。打算评测时关掉 cuDNN 注意力（`torch.backends.cuda.enable_cudnn_sdp(False)`）再跑，还没改。
- **本机用的 Q4 + Ollama 版本没评测**。集群上测的是 bf16、不按 schema 约束输出；本机 Ollama 是 Q4、按 schema 约束输出。要拿它当本机兜底模型，还得像前两个模型那样合并、转 GGUF、压成 Q4_K_M、放进 Ollama 再测一遍。12-09 另一份 Qwen4 LoRA（作业 12549521）在集群上合并、压到了 Q4_K_M（34 GB），但没放进 Ollama 评测；那条路要改的几处脚本（合并时按多模态模型加载、导出时不写死 Qwen3.5 的架构名）没合进仓库。

### 12.4 原来的判断照旧

没微调的模型单句理解已经接近满分，**微调 Intake 能提升的空间不大**。值得看的是：错的那几题会不会变对，回答会不会更快、更稳，别的步骤有没有被带坏。4B 和 35B 两次都是这个结果：不变差、更快、多对几题；Qwen4 目前的单句四套也是这样。

## 13. 文件

| 文件 | 做什么 |
|---|---|
| `make_data.py` | 造 Intake 的训练数据（第二版），去掉和评测题像的 |
| `train_lora.py` | LoRA / QLoRA 训练；`--inspect` 看层名，`--max-steps` 试跑，`--resume` 接着训，`--targets re:<正则>` 按全名挑层 |
| `merge_lora.py` | 把 LoRA 合进底座，存成完整的 Hugging Face 模型目录 |
| `fetch_and_eval.sh` | 本机：断点续传下载 GGUF → 装进 Ollama → 跑六套评测 → 卸载 |
| `ollama/Modelfile.qwen35-4b` | Ollama 的配置，模板和采样参数照抄原版 `qwen3.5:4b-q4_K_M`（35B 的原版一样，也用这份） |
| `apptainer/nps-train.def` | 训练容器的配方 |
| `slurm/build_image.sbatch` | 建容器（short 分区） |
| `slurm/download_model.sbatch` | 下底座模型，打成一个 tar（short 分区） |
| `slurm/train_qwen35_4b.sbatch` | 训练 Qwen3.5 4B（gpu 分区，一张 A100） |
| `slurm/train_moe_35b.sbatch` | 训练 Qwen3.5 35B-A3B（MoE；gpu 分区，一张 H200） |
| `slurm/export_qwen35_4b.sbatch` | 合并 + 转 f16 GGUF（short 分区；35B 加 `NAME=Qwen3.5-35B-A3B`，用 `-p courses-gpu --mem=240G`） |
| `slurm/quantize_gguf.sbatch` | 编译 llama.cpp、压成 Q4_K_M（short 分区） |
| `slurm/train_qwen4.sbatch` | 训练 Qwen4 35B-A3B（gpu 分区，一张 H200）：venv 解到本地盘、记显存，默认 `--eval-after` 训完接着评测 |
| `slurm/setup_qwen4.sbatch` | Qwen4 的环境：在本地盘建 venv、打成一个 tar，下底座（short 分区，只做一次） |
| `slurm/fix_torch_cu128.sbatch` | 把 venv 里的 torch 换成 CUDA 12.8 的版本 |
| `prefetch_kernels.py`、`slurm/prefetch_kernels.sbatch` | 先把 Qwen4 要的 kernels 下好，GPU 作业不联网 |
| `slurm/validate_data.sbatch` | 训练前检查数据和分词器 |
| `slurm/bench_storage.sbatch` | 测 `/scratch` 和计算节点 `/tmp` 的读写速度 |
| `slurm/eval_qwen4_hf.sbatch` | 在集群上用 Transformers + PEFT 评测原版和微调版（调 `copilot/eval/hf_eval.py`） |
| `slurm/eval_preflight.sbatch` | 只用 CPU 回放本机的原版录音，检查集群上的打分没走样 |
| `results/` | Qwen4 的训练记录、单句四套的报告、CPU 预检的汇总（`qwen4-intake-v2/`、`qwen4-preflight/`） |
| `requirements.txt` | 训练要的包（容器里装的就是这些） |

不提交的：
- `data/`：按 seed 重造；
- `data-v1/`：第一版数据，留着对照；
- `runs/`；
- `models/`：GGUF 文件，4B 2.6 GB、35B 约 21 GB。

第二版 4B 的 Q4_K_M 的 sha256 是 `ab07fa07…c901`。

来源：Explorer 的分区、登录、SSH 密钥按 rc-docs.northeastern.edu 和 rc.northeastern.edu（2026-12-07、12-08 读的；12-08、12-09 登上去核对过）；Qwen3.5、Qwen4 按 Hugging Face 上的模型卡；其余数字都是 12-09 在集群上实际跑出来的。
