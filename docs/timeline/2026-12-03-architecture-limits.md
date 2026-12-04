# 12-03：架构图画出多 agent，标上几轮、几秒（分支 `docs/architecture-limits`）

- 为什么做：仓库主人问多 agent 在哪里能看出来、架构图里有没有写多少轮、多少秒的窗口。查下来，后台“一句话怎么走”那张总图还是多 agent 之前的样子（只有“Critic 太满就放松一次”），没画规划 agent、审查 agent、search agent；时间、轮数只写了“每次调模型 20 秒”。
- 改了什么（`src/components/admin/architecture-diagram.tsx`，中英文）：
  - 服务里画出排行程那一路：调度员 → 摘条件 → 规划 agent → 行程引擎 → 逐条判分 → 审查 agent，没做到的回到引擎再排、最多 3 轮，都做到了（或 3 轮用完）再写说明；问问题那一路：search agent ⇄ 查询工具。
  - 每个框、箭头上写上限，都对着代码里的常量：调度员看最近 4 轮对话（`dispatcher.py` 的 `HISTORY_TURNS`）；审查最多 3 轮（`team.py` 的 `MAX_ROUNDS`）；search agent 最多 4 次模型、一步查 3 个、共 20 秒（`agent.py`）；每次调模型最多等 20 秒（`providers.py` 的 `CHAT_TIMEOUT`）；行程引擎、判分各最多 120 秒；一次查询最多 60 秒；网站中转等 Copilot 最多 120 秒（`chat/route.ts`）；查 Copilot 开没开 30 秒、最多问 4 次；Modal 只开 1 台、闲置 5 分钟关机、一次请求最多 180 秒（`deploy/modal/app.py`）；限流每个来源每分钟 20 句、每天 300 句，所有人每天 2000 句（`guard.py`）。
  - 每晚读公告那一栏的模型顺序原来超出框，拆成两行；CI 门禁写成 11 组（原来写 10 组）。
- 没做（仓库主人说先不用）：一轮对话的总时间上限。现在每一步各有超时，整轮没有封顶，最坏情况可能超过网站中转的 120 秒。
- 验证：后台中英文两版都截图看过；网站 242 个测试、tsc、eslint 都过。
