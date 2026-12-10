# 12-09：训练教程补上 Qwen4 35B-A3B（分支 `docs/train-readme-qwen4`）

## 为什么做

- #158 训完了 Qwen4 35B-A3B、在集群上评测，但给组员照着做的 `copilot/train/README.md` 没跟着改：还写着 Qwen4 是“下一个”，还说 `slurm/train_qwen4.sbatch` 是旧写法、先别用，可 #158 正是改好并用了这个脚本。

## 改了什么

- `copilot/train/README.md`：
  - 标题、英文摘要：加上 Qwen4 的结果和它的评测路不一样（集群上 bf16、Transformers，不压缩、不进 Ollama）；
  - 第 0 节：加 Qwen4 的成绩表（单句四套 147/152 → 150/152，两套长对话还没成绩），写明这还不是本机会用的 Q4 + Ollama 版本，换不换兜底模型定不了；
  - 第 4 节：补上 #158 的 venv 打包办法和 `/scratch` 读大文件比 `/tmp` 快的测速；
  - 第 11 节：加 Qwen4 训练、单句评测的用时；
  - 第 12.3 节：从“下一个”改成训完了：环境、分词器 `tokenizer-compat/`、挂哪些层、`--eval-after`、集群上评测和 CPU 预检、撞短语、命令；没做完的两件（长对话卡在 cuDNN 注意力、Q4 + Ollama 版本没评测）；
  - 第 13 节：`train_qwen4.sbatch` 不再写“先别用”，加上 #158 新加的脚本和 `results/`。
- 成绩和原始数据都照 #158 的 RESULTS.md 和 `train/results/`，没有新跑评测。

## 没做的

- 本机另训的一份 Qwen4 LoRA（作业 12549521）已在集群上压成 Q4_K_M，仓库主人定不再接着测，那几处导出脚本的改动没提交。
