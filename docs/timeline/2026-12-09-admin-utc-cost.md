# 12-09：后台每天按 UTC 分天、柱子上显示花费（分支 `fix/admin-utc-days`，PR #160）

- 为什么做：线上后台在美国晚上打开时，“每天”的图里没有今天（UTC 已经是第二天）的对话，“今天的免费额度”也少算（Gemini 实际 31 次，显示 9 次）；柱子上方的花费一直不显示。
- 时区：Copilot 的运行日志按 UTC 分天（`monitor.py` 的 `runs/<UTC 日期>.jsonl`），Modal 和 GitHub Actions 上的计费总账也是 UTC，后台原来按浏览器当地的日期算。改成按 UTC（`admin-dashboard.tsx` 的 `utcDay`），图表说明和额度标题写明“UTC”。本机跑的 Copilot 总账按当地日期记，这部分还可能差几个小时。
- 花费：`monitor.daily` 原来用 `call_cost`（只算实际付的钱，免费档是 0），改成和 `usage()` 一样用 `estimate_cost`；后台先用接口里已有的 `usage.days`，Copilot 发版以前网站上也能看到。加了测试 `test_monitor_daily_cost_counts_free_tier_models`。
- 用线上数据的副本在本机验证过（太平洋时间 12-09 晚）：图是 12-04 到 12-10，12-04 柱子 $0.07、12-10 $0.02。
