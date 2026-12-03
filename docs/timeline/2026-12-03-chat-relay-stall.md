# 12-03：对话框一直停在“在写说明”（分支 `fix/chat-relay-stall`）

- 现象：仓库主人在线上点英文例句 “Yellowstone and Grand Teton next July, 6 days, with a 5-year-old, in and out of Salt Lake City”，对话框停在 “Writing it up” 三分钟还没出来。
- 查：线上 Copilot 的记录这一轮 14–16 秒就排好了（3 次 Gemini 调用）；直接连 Copilot 的流式接口，7.6 秒发出回复、连接马上关了；经过网站的中转接口（`/api/copilot/chat`）就只收到进度，回复那一行一直不来。
- 原因：中转接口把 Copilot 的 NDJSON 一行行转给浏览器，ReadableStream 的 `pull` 每次只读一块，读到半行就返回、什么都没交出去，ReadableStream 就不会再来 `pull`，整个流卡死。回复那一行带着整个行程，两座公园 6 天的有 18 KB，超过约 16 KB 时会被拆成几块送到；以前测的行程小，一块装得下，所以没碰到。
- 改：转发挪到 `src/lib/copilot/relay.ts`（`ndjsonRelay`），一次 `pull` 至少交出一行才返回，最后一行后面没有换行也照样交出去；加了测试 `tests/copilot-relay.test.ts`（回复拆成三块、最后一行没有换行；把修复去掉时测试卡住、一条都过不了）。顺带修了英文进度里的天数（“July, days” → “July, 6 days”，模板少写了数字）。
- 验证：本机网站连线上 Copilot，curl 经过中转接口 14 秒收到回复、连接关闭；浏览器里点同一句例句，12 秒出结果。网站 242 个测试、tsc、eslint 都过。这次一共用了约 12 次免费的 Gemini 调用（复现 3 次、直连 1 次、修好以后 2 次，每次约 3 次调用）。
- 不用发 Copilot 新版本：改的是网站，合并以后 Vercel 自动部署就好了。
