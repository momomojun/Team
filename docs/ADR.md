# 架构演进与计划书偏差说明 / Architecture Decision Records (Proposal vs. Implementation)

本文档用于说明 **CSYE 7374 (LLMOps)** 开学初提交的《项目计划书》（`Project_Proposal_NPS_Guide_Copilot`）与最终落地系统之间的差异、实际选型及工程取舍依据，供期末报告与 12 月 10 日答辩直接引用（对应 [GOALS.md](GOALS.md) 中的 **A6、P3、P4、P12、P16、P17、P22、P24、P25**）。

> **核心原则**：所有偏离原计划书的改动均非“功能缩水”，而是基于延迟、运维成本、无服务器架构限制与实测准确率作出的工程权衡，并在仓库中留有测试、评测数据或代码依据。

---

## 一、计划书 vs. 最终实现总览表

| 编号 / 维度 | 计划书原方案（2026-10-13） | 最终实装方案（2026-12-04） | 变更原因与实测依据 | 仓库证据 |
|---|---|---|---|---|
| **P3 数据规模** | 48 座国家公园、768 个景点 | **64 座美国国家公园**（全美齐备）+ 3 座加拿大落基山 + 4 处园外名胜、**987 个景点**、364 条步道、**1,996 条知识条目** | 课程期间持续补齐东部、阿拉斯加与夏威夷公园及官方核对，数据导出自动校验不遗漏 | `src/data/parks.ts`、`copilot/contracts/knowledge.jsonl`、`snapshot.py` |
| **P7 向量检索** | 本地切块 + Embedding 存入 **Chroma** | **Gemini Embedding 2（768 维）+ Neon PostgreSQL (`pgvector`)**，BM25 作退路 | Modal 无服务器容器不带本地嵌入模型与持久化本地向量库；网站账户已使用 Neon，直接复用 `pgvector` 零额外运维。48 题检索 `R@5` 从 BM25 的 `0.81` 升至 **`1.00`**，问答正确率 `73% → 94%`（英文 `44% → 88%`） | `copilot/nps_copilot/vectors.py`、`embeddings.py`、`eval/RESULTS.md` |
| **P11 模型选型** | 1 个低成本商业 API + 1 个开源 Ollama 模型 | **免费云端优先链**（Gemini 3.5 Flash Lite → Nemotron 3.5 Super → Qwen3.8 27B）→ **DeepSeek Flash（付费兜底）** → **本机 Qwen3.5 35B-A3B（Ollama）** | 云端免费档兼顾速度与准确率（`live-v1` Gemini 首跑 `19/20`、修后 `20/20`）；本机经对照淘汰会编造的 Qwen3 4B，保留 4B 作 CI 回放、35B-A3B 作强理解本地兜底 | `copilot/nps_copilot/providers.py`、`eval/RESULTS.md` |
| **P12 分步模型路由** | 每个 Agent 固定绑定不同模型 | 已实现 `COPILOT_STEP_MODELS`（`StepRouter` 支持全 7 步，单步包裹 `ProviderChain` 自动兜底），默认用同一容错链；**已完成 9 组对照（含本云混合 A/B/C 与 Modal 纯云端 D/E）** | Modal 线上无本机 Ollama，因此线上可跑 **纯云端路由 E**（前门 `dispatch/intake=Gemini`，规划/审查/QA `=DeepSeek`），`28/30` 准确率下将 **P95 延迟从 7.86s 腰斩至 3.75s**；本机混合场景下 4B+Gemini 可省 **54.4%** 成本、4B+35B 达 **`29/30`** | `providers.py` (`StepRouter`, `CHAT_STEPS`)、`eval/routing.py`、`eval/RESULTS.md` |
| **P14 / P16 多智能体编排** | 5 个纯 LLM Agent（Intake / Retriever / Planner / Critic / Writer），Critic 最多退回 3 轮 | **混合确定性 + LangGraph 8 节点多 Agent 协作**：`understand → (dispatch \| legacy) → team_plan → plan_trip ↔ team_review (≤3 rounds) → finalize → finish`（SQLite 检查点），另配 **Search Agent（9 工具）** | 行程排程由确定性代码完成（零时间/地理幻觉：排行程 A/B/C 对照全对率纯模型 `40%` vs 加资料 `63%` vs 引擎 **`83%`**）。软要求由规划/审查 Agent 商量（`soft-v1` 从调度员 `7/30` 提至 **`28/30`**，对照集 `soft-v2` 零编造） | `graph.py`、`pipeline.py`、`team.py`、`agent.py`、`eval/planners.py` |
| **P17 事实溯源** | Writer 行程说明逐句附带引用来源 | **问答（QA）保留来源引用**；**行程说明改为确定性 `faithful()` 数字/景点校验 + 网站每站“资料出处”卡片** | 逐句加注引用会破坏行程说明可读性且增加输出截断风险；改由 `writer.py` 代码核对所有数字、时间与景点名（对不上即退回模板），兼顾零编造与流畅度 | `copilot/nps_copilot/writer.py`、`docs/TRUST.md` |
| **P22 演示界面** | **Streamlit** 独立 Demo UI | 直接集成进 **Next.js 网站 `/plan` 行程页的 ChatGPT 式对话流** + 独立中英文后台 `/zh-Hans/admin`、`/en/admin` | 避免双界面割裂：用户在同一个页面即可对话规划、实时看到地图联动与“这一步做了什么”，后台同步展示架构图、评测与监控 | `src/components/plan/copilot-chat.tsx`、`src/components/admin/` |
| **P24 Staging 与托管** | AWS Academy 或 Render（后曾计划 HF Docker Space） | **Vercel（前端）+ Modal（Copilot Staging & Production，idle 缩容到零）+ GHCR 容器仓库** | HF Docker Space 转为付费 PRO；AWS Academy/Render 冷启动与配置不便。Modal 支持从同一 GHCR 镜像部署 `staging`（合并 `main` 自动触发，含真实 LLM `--canary` 探针）与 `production`（`copilot-v*` tag 触发，可一键回滚） | `deploy/modal/app.py`、`.github/workflows/copilot-staging.yml`、`modal-deploy.yml` |
| **P26 / EvalOps 安全与盲测** | 依赖基础限流与单次开发集打分 | **API 入口 Prompt 注入前置护栏（`guard_blocked` 记入日志与 `/admin`）+ 100 题零泄漏盲测集 `blind-v1`** | 拦截套话/越权请求节省 token；`blind-v1` 在 DeepSeek `83/100`、Gemini `82/100`，零泄漏暴露真实短板 | `guard.py`、`monitor.py`、`eval/cases/blind-v1.jsonl`、`eval/RESULTS.md` |
| **P25 线上可观测性** | MLflow 追踪线上每一轮对话 | **线上：JSONL 日志 + `/stats` + `/admin` 看板 + 计费总账 + SLO 每日自动巡检开 Issue 告警**；**离线评测：本地 MLflow（`COPILOT_MLFLOW=1`）** | Modal 容器空闲即缩容休眠，常驻 MLflow Server 成本高且功能重叠；`monitor.check_slo` + `.github/workflows/slo-monitor.yml` 把报错率、编造退回率、延迟与点踩率自动闭环到告警与 Modal 回滚 | `monitor.py` (`check_slo`)、`scripts/check_slo.py`、`.github/workflows/slo-monitor.yml`、`ledger.py` |
| **P29 镜像标签与可追溯** | `git SHA + prompt version + data hash` | 已按计划实现 **双标签 + `/health` 暴露**：`copilot-v*` 与 `sha-<commit>-p<prompt8>-d<data12>`，且启动时 **Pydantic 校验快照** | 任何一轮日志均可反向定位代码提交、提示词版本、12 位数据内容 hash 与当日 NPS 公告快照 hash | `data_version.py`、`snapshot.py`、`release.yml` |

---

## 二、团队分工与实际产出（对应 A9 / P2）

| 成员 | GitHub | 计划书原定职责 | 实际分工与已交付产出 |
|---|---|---|---|
| **Jun Zhai** | `momomojun` | 数据、Agent、CI/CD | 主导全站与 Copilot 核心架构、确定性引擎与多 Agent 协作（Dispatcher / Search Agent / Planning & Review Team）、11 组 CI 回放门禁 + 回归注入测试、`sha-p-d` 追溯、Modal 部署与回滚、用户反馈飞轮（`v0.2.0`–`v0.7.4`） |
| **Tianyue Chen (Jaden)** | `JadenChen10` | 评测、指标、监控 | 提出国家公园安全与野生动物危险模块需求（O63，已上线 `/safety` 及各公园安全页）；负责每周 Scrum 推进与状态汇报中的网站端改版/图集升级展示；协助演示准备 |
| **Huiling Fu** | `huilingfu95-source` | 部署（原第 3 人占位） | 提出采用 Neon 方案，完成 Neon Auth 注册登录与云端存储 `user_trips` / `chat_threads`（PR #88）；Neon 同时承载 Copilot 语义检索 `pgvector` 向量库；负责每周汇报中的数据侧（数据版本、启动校验、WZDx 道路事件）演示 |

> 注：以上记录已同步至 [PROJECT.md](PROJECT.md) 与每周 Scrum 文档（[docs/scrum/](scrum/)）。
