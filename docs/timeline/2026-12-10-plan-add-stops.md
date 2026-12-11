# 12-10：行程排好以后再加景点，挤到一起、绕路，Copilot 改天数后又丢了（分支 `fix/plan-add-sight`）

## 为什么做

仓库主人用行程页 Copilot 的 Zion 例句测加景点：

- 加了 Emerald Pools、Angels Landing、The Narrows、Canyon Overlook 四个，点“放进每天”以后：
  - 整趟从头重排，Copilot 排好的顺序全打乱了；
  - 第一天从东边的 Canyon Overlook 绕到西北角的 Kolob 再回峡谷；
  - The Narrows（6 小时）和 Angels Landing（5 小时）挤在同一天，最后一天塞了 6 站。
  - 原因：这个按钮用的是 `trip-plan.ts` 的 `planTrip`，是很早的简单重排（排一条线再切成几天），不看节奏。
- 接着跟 Copilot 说 “change to 4 days”，自己加的景点全没了。
  - 原因：Copilot 每次都整份换掉行程，它不知道用户在页面上加过什么。

## 改了什么

- `src/lib/trip-plan.ts` 加 `placePool`：新加的景点一站一站放（长的先放）。
  - 每一天都试着加进去、按 `arrangeDay` 重排这一天，挑多花时间最少的那天。
  - 超过节奏上限（`DAY_LIMIT`）、多出提醒、回住处变晚都算进代价。
  - 只动放进新景点的那几天；“今天”以前的天不放。
- `planner.tsx`：
  - 待安排那一块和底部提示条的“放进每天”改用 `placePool`（“今天”模式的“重排剩余行程”、“重新生成攻略”还是整趟重排）。
  - Copilot 接着改行程时，记下它上一次排的景点；行程里多出来的（用户自己加的）、新行程里又没有的，带到新行程里，用 `placePool` 放进合适的那天。
  - 播路线动画的 key 从 `Date.now()` 改成计数器（React 编译器的 lint 报它在渲染时调用）。
- `tests/place-pool.test.ts`：原来每天的景点不挪、一个不少，两条最长的步道不在同一天，“今天”以前的天不放。

## 检查

- `npm test` 247 个全过，`tsc`、`eslint` 通过。
- 本机按仓库主人的步骤走了一遍（Copilot 的两轮回复是线上录下来的，页面上用回放代替调用）：
  - 3 天：四个新景点分到三天，Narrows 和 Angels Landing 不同天，原来每天的景点都在；
  - 改成 4 天：四个景点都还在，分在第 2、3 天。
  - 这四个光停留就 13.5 小时，放进“轻松”节奏的行程本来就太满，第 2 天照常提示“超过 11 小时”。
