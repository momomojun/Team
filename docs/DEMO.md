# 12 月 10 日项目演示剧本与期末报告提纲 / Dec 10 Demo Script & Final Report Outline

> **演示日期**：2026-12-10（总时长控制在 **5–7 分钟**，含问答与回滚展示）
> **线上地址**：网站 `https://team-peach-five.vercel.app/en/plan` · 英文后台 `https://team-peach-five.vercel.app/en/admin` · 评测对比页 `https://team-peach-five.vercel.app/en/admin/evals` · Copilot 服务 `https://momomojun--nps-copilot-web.us-east.modal.run`

---

## 一、演示前 15 分钟检查清单（必做）

1. **预热 Modal 容器**：提前打开一次 `https://momomojun--nps-copilot-web.us-east.modal.run/health` 或在页面发送一句测试消息，确认返回 `copilot/0.7.4`（或最新版本）、`graph: "langgraph"`、`retrieval: "vector"`，避免现场首轮 30 秒冷启动等待。
2. **调高教室同 Wi-Fi 限流**：如果演示时有多位同学/老师同时在同一 Wi-Fi 下访问，提前在 Modal Secret `nps-copilot` 中临时提高 `COPILOT_RATE_MINUTE`（默认 20）与 `COPILOT_RATE_DAY`（默认 300）。
3. **准备降级备份**：在本地开一个标签页打开最近一次干净的 PR 评测评论截图，以及本地 `start.cmd` 作为备用（防止教室网络或云端免费额度瞬间触顶）。
4. **确认演示分工**：
   - **Jun Zhai**：主讲 LLMOps 架构、多 Agent 对话与取舍、CI/CD 门禁与 Modal 一键回滚、数据飞轮；
   - **Tianyue Chen**：展示网站端深色改版、地图联动与 `/safety` 安全模块；
   - **Huiling Fu**：展示 Neon 登录存档、数据版本 `sha-p-d` 追溯、Pydantic 启动校验与实时道路/公告处理。

---

## 二、现场演示逐分钟剧本（约 6 分钟）

### 第 1 幕（0:00–0:45）：问题引入与混合架构（Tianyue / Jun）
- **操作**：打开 `https://team-peach-five.vercel.app/en/plan`。
- **台词要点**：
  > “纯大模型规划旅行最大的问题是**幻觉和不可复现**——它会编造闭园的公路、算错开车时间。我们的核心设计是：**LLM 只负责听懂自然语言和解释，行程计算全部交给确定的 TypeScript 引擎和实时 NPS 数据**。”

### 第 2 幕（0:45–2:15）：多 Agent 软要求协商与可控取舍（Jun）
- **操作**：直接点击首屏“有要求也能照顾 / Multi-agent”示例（或输入）：
  `Yosemite for 5 days from Fresno on June 10, 2027, a rest day in the middle, no more than 2 hours of driving a day, relaxed pace`
- **观察并展示**：
  1. 进度动画实时展示真实步骤（理解需求 → 排路线 → 写说明）。
  2. 回复里明确给出**做到与未完全做到的取舍**（例如休息日已安排，但某段入园车程超过 2 小时限制及原因——数字全由代码算，不由模型编）。
  3. 展开回复下方的 **“What the Copilot did”**：指出金色圆点（Dispatcher、Planning Agent、Review Agent、Writer 调用了模型）与白色圆点（`plan_trip` 确定性引擎，零模型调用）。
  4. 滚动右侧/下方行程卡片，展示地图自动联动到对应天与安全提醒。

### 第 3 幕（2:15–3:15）：Search Agent 与 Neon 语义检索（Jun / Huiling）
- **操作**：在同一会话追问一句需要多工具查询的问题：
  `Which national parks are good this season?`（或 `Do I need a reservation to get into Arches?`）
- **观察并展示**：
  - Search Agent 自主选择网站内置查询工具（如 `season_rank` / `booking`）和 Neon `pgvector` 语义知识库（`1,996` 条），最多 4 步内带着**出处标注**和可点击的公园按钮作答，不编造规则外信息。

### 第 4 幕（3:15–4:15）：用户反馈数据飞轮与质量/成本看板（Jun / Huiling）
- **操作**：
  1. 在刚生成的回复下方展示 **`👍` / `👎` 反馈按钮**（说明也支持隐式信号：`corrected`、`edited_after`、`abandoned`）。
  2. 切到 `https://team-peach-five.vercel.app/en/admin`：
     - 展示顶部的系统架构图与边界标注（轮数、超时与限流）；
     - 展示 **Data & Prompt Traceability**（`sha-p-d` 数据/提示词/代码版本 hash）；
     - 展示 **Model Usage & Billing Ledger**（多模型容错链调用分布、估算成本与免费额度监控）和 **User Feedback** 面板（“复制成评测题草稿”直接接回回归测试集）。

### 第 5 幕（4:15–5:30）：EvalOps 门禁、回归注入与一键回滚（Jun）
- **操作**：
  1. 打开 `https://team-peach-five.vercel.app/en/admin/evals`（或 GitHub PR 里的 `copilot-eval-summary` 评论）：
     - 展示 **11 组 CI 回放门禁**、**排行程 A/B/C 对照**（纯 LLM 40% → 加资料 63% → 确定性引擎 83%）、**多 Agent 软要求对照**（调度员 7/30 → 多 Agent 28/30）以及 **Regression Injection（9/9 拦截劣质提示词/弱模型/坏数据）**。
  2. 打开 GitHub Actions 的 **Deploy Copilot to Modal** 工作流页面（展示无需重新构建即可选择历史 tag 如 `copilot-v0.7.3` 一键回滚）：
     > “发版走 `copilot-v*` tag 构建不可变镜像并携带 `sha-p-d` 校验标签；一旦线上监控或用户点踩率异常，在 Actions 选择上一个已验证版本 tag，1 分钟内完成回滚。”

---

## 三、期末报告（Final Report）建议结构

1. **Problem & Motivation**：为什么旅行规划是典型的 LLMOps 问题（数据高频变动如季节封路/抽签、隐性退化、多模型成本不透明、结果可由确定性代码客观判定）。
2. **System Architecture & ADR**：混合确定性引擎架构图 + 直接引用 [ADR.md](ADR.md) 的计划书偏差对照表（说明为何从 Chroma 迁至 Neon pgvector、从常驻 MLflow 改为 JSONL+Admin、从 Streamlit 嵌入 Next.js 等）。
3. **Agentic Workflows & Guardrails**：Dispatcher + Planning/Review 多 Agent（≤3 轮协商）+ Search Agent（9 工具）；6 层退路护栏与 Pydantic 启动验货。
4. **EvalOps & Ablation Results**：直接引用 `copilot/eval/RESULTS.md`（检索 0.81→1.00、Search Agent 19/44→39/44、规划 A/B/C 40%→63%→83%、多 Agent 7/30→28/30、注入拦截 9/9、模型路由成本对照）。
5. **CI/CD, Monitoring & Data Flywheel**：11 组回放门禁、Modal Staging/Prod 隔离、不可变镜像标签与回滚演练、用户反馈到门禁的数据飞轮闭环。
6. **Team Contributions & Lessons Learned**：三人分工表、线上真实镜像踩坑复盘（`v0.6.0` 缺 `server-only`、`v0.7.2` 缺 `soft-check` 脚本导致建立容器内冒烟测试）。
