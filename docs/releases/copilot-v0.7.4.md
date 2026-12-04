# Copilot v0.7.4（2026-12-04）

加了用户反馈（数据飞轮的第一步）。

## 新增

- **`POST /feedback`**：网站的 👍 👎（点踩带原因、可以写一句）和看出来的信号（排完以后自己改了行程、点了“再试一次”、网页这边出错）写进运行日志旁边的反馈日志 `runs/feedback/<日期>.jsonl`，按来源限流（每分钟 30 条、每天 500 条）。
- **回复里带 `turn`（第几轮）**：网站按会话号和第几轮把反馈对上日志里的那一轮。
- **纠正自动记一条**：下一句是“不对”“我说的是……”“that's not what I meant”时，给上一轮记一条 `corrected`。
- **`/stats` 多了 `feedback`**：按版本的轮数、👍 👎、点踩比例、原因、信号（追问了 30 分钟没再回也算一种，回答问题的那一轮不算），最近 40 条带这一趟说过的话和评测题草稿。后台“用户反馈”一节用它。

## 其他

- 开发依赖加了 httpx，CI 装 `copilot[dev,api]`：接口测试（test_guard、test_feedback）原来因为没装 httpx、FastAPI 一直被跳过，其中一条早就过时（回复里加了 steps 以后没跟着改），这次改对了。

## 怎么用、回滚

```bash
COPILOT_TAG=copilot-v0.7.4 docker compose -f copilot/docker-compose.yml up -d
```

回滚到上一版：`COPILOT_TAG=copilot-v0.7.3`；Modal 上在 Actions 里手动跑 “Deploy Copilot to Modal”，tag 填 `copilot-v0.7.3`。回滚以后网站不显示 👍 👎（回复里没有 `turn`），别的照常。

---

# Copilot v0.7.4 (2026-12-04)

Adds user feedback, the first step of a data flywheel.

## New

- **`POST /feedback`**: the site's thumbs up/down (a thumbs-down carries reasons and an optional note) and inferred signals (editing the trip right after a plan, clicking "Try again", errors in the browser) are written to a feedback log next to the run logs, `runs/feedback/<date>.jsonl`, with per-source rate limits (30 a minute, 500 a day).
- **Replies carry `turn`**: the site matches feedback to the exact turn in the logs by session and turn number.
- **Corrections are recorded automatically**: when the next message starts with "不对", "我说的是…" or "that's not what I meant", the previous turn gets a `corrected` signal.
- **`/stats` gains `feedback`**: turns, thumbs up/down, thumbs-down rate, reasons and signals per version (a follow-up left unanswered for 30 minutes also counts, except after answering a question), plus the latest 40 items with the trip's earlier messages and an eval case draft. The dashboard's "User feedback" section uses it.

## Other

- httpx is now a dev dependency and CI installs `copilot[dev,api]`: the API tests (test_guard, test_feedback) had always been skipped for lack of httpx and FastAPI, and one of them was long out of date (it hadn't been updated when replies gained `steps`); it's fixed now.

## Use and rollback

```bash
COPILOT_TAG=copilot-v0.7.4 docker compose -f copilot/docker-compose.yml up -d
```

To roll back: `COPILOT_TAG=copilot-v0.7.3`; on Modal, run "Deploy Copilot to Modal" manually in Actions with the tag `copilot-v0.7.3`. After a rollback the site hides thumbs up/down (replies have no `turn`); everything else works as before.
