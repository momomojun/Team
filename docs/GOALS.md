# 目标和要求清单 / Goals and Requirements

仓库主人提过的所有要求、计划书和课程作业里承诺的东西，每一条现在做到哪了。**这是项目的目标清单**：做完一项就把它的状态改成已完成、写上证据（PR、文件），并在上面“还没完成的”里打勾或删掉；新的要求也加进来。项目现状和下一步的顺序见 [PROJECT.md](PROJECT.md)。

**English summary.** Every requirement the owner has asked for, every promise in the proposal and every course requirement, with its current status and evidence. The open items are listed first as a checklist; full tables follow. Update a row when it's done and tick it off above.

来源：2026-10-18 把仓库主人从 9 月 23 日起在各个 Claude Code 会话里说过的话全部抽出来（网站最早在 `momomojun/NPS-guide`，10-16 复制到这个仓库），加上课程作业要求、课程大纲和计划书，逐条对照仓库核对。状态：已完成 / 部分完成 / 没做 / 改主意或放弃；规则和决定写“已执行”。

## 还没完成的（按方向分组，括号里是下面完整表里的编号）

### 课程和计划书
- [x] 计划书偏差说明与决策对比表（ADR）：已整理《计划书 vs. 最终实装决策对照表》（[ADR.md](ADR.md)），说明 Chroma → Neon pgvector、线上 MLflow → JSONL + `/admin`、Streamlit → 嵌入 Next.js、AWS/Render → Modal 等工程取舍依据（A6、P3、P4；10 月 29 日那周提交状态待仓库主人最终确认）
- [x] 组员分工落实到仓库里：Jun Zhai（Copilot/LLMOps/CI/CD）、Tianyue Chen（网站与 `/safety` 需求、Scrum 协调）、Huiling Fu（Neon 账号存档 PR #88 与云端数据演示）已写入 [ADR.md](ADR.md)、[PROJECT.md](PROJECT.md) 及周报（A9、P2）
- [x] 11 月 5 日起每周 scrum：已补齐 2026-11-05 至 2026-12-03 共 5 周周报至 [docs/scrum/](scrum/)（A7）
- [ ] 12 月 10 日演示：演示界面（`/plan`、`/admin`、`/admin/evals`）与演示剧本（[DEMO.md](DEMO.md)）已备好，待 12-10 现场演示与期末报告定稿（A8、P22、P31）

### Copilot（LLMOps）
- [x] **让模型当“调度员”**（10-18 做了，PR 见 [timeline/2026-10-11-to-10-19.md](timeline/2026-10-11-to-10-19.md)）：看整段对话，决定调用排行程、查资料、改某一天、换住处、追问还是回答（工具调用），代码照旧核对事实；这样“多智能体”才名副其实（O58、P14、P38、A2）
- [x] 单独的查询工具：某天开没开、两点车程、搜景点（P15；10-21 做了，回答问题时调用，见 [timeline/2026-10-21-copilot-tools.md](timeline/2026-10-21-copilot-tools.md)）
- [x] 一句话里又改条件又提问（O55，调度员改造后做到；“紧凑要几天”资料里没有，不编）
- [x] 多轮对话评测集，先提交期望再跑，当门禁（O57：conversation-v1、v2）
- [x] **search agent**：回答问题时让模型自己选工具（查资料、查开没开、查车程、按条件找景点、按季节比公园），查几步再带着出处回答；先只用站内工具，评测里答不了的多了再考虑接 Tavily 联网搜官网（O93；11-13 第 1 步：评测题 `agent-v1` 44 道先写好、提交，第 2 步工具加到 9 个；11-14 第 3、4 步：会自己查的那一圈 `agent.py` 和假模型测试，默认关着；11-14 第 5 步评测脚本 `eval/agent.py`，Gemini 录了一次：自己查 36 / 44、找一次就答 19 / 44，基线进了 CI；11-14 修了查出的几处、提示词 agent_v2 重录：自己查 38 / 44；又修了没写年份的过去日期、“几月去最好”两处，只重录受影响的 10 题：还是 38 / 44（日期那题过了，季节题有一题判分偏严）；11-16 按 PR #110 的审阅意见修了几处、重录受影响的 9 题：39 / 44；下一步决定线上要不要打开，见 [timeline/2026-11-13-agent-eval-cases.md](timeline/2026-11-13-agent-eval-cases.md)）；11-20 随 copilot-v0.6.0 发布；11-23 仓库主人在 Modal 正式环境加了 `COPILOT_QA_AGENT=1`，线上打开（“我想去沙漠玩，有什么国家公园推荐”走了 2 步、调了按季节比公园）
- [x] 评测集扩到约 150 条（P18：现在 281 条，其中英文 41 条；holdout-v2 70 组先冻结再跑，约四成刁难）
- [x] 对照实验（P35）：回答问题（11-11）和排行程（11-22）两条路的 A/B/C 都做了，排行程全对的行程 40% / 63% / 83%（只靠模型 / 加景点资料 / 完整系统），见 RESULTS.md。回归注入（P34）11-22 做完：更差的提示词、更弱的模型、坏数据都能拦住（`eval/injection.py`，CI 每次跑）
- [x] 用模型给回答有没有依据打分（LLM-as-judge）（P20；10-20 `eval/judge.py`，两个裁判交叉、带校准题，成绩在 RESULTS.md）
- [x] 漂移测试（插入一条新的关闭公告，看多久反映出来）、故障测试（模型超时、NPS 接口挂了）（P36、P37；10-20 量了时间、改成距上次读超过 6 小时就现读；故障测试和混沌测试在 RESULTS.md）
- [x] 每天读 NPS 实时公告、模型提取关闭信息（10-19 提取、评测、接进 Copilot、每晚抓公告；10-20 每晚抽查模型分数、掉了开 issue，提议改 `closures.ts` 推到 bot 分支由人开 PR 合并，关闭清单发布给网站行程页用）；仓库主人 10-20 定“模型提议、人来批”，不直接取代 `closures.ts`（O60、P8、P30）
- [x] 数据版本：快照的 hash，每个回答记下模型名和数据版本（P9、P32、P33、A4；11-22 做了，见 [timeline/2026-11-22-data-version.md](timeline/2026-11-22-data-version.md)）
- [x] 监控：token、成本、看板（P25；10-19 每轮日志记下每次模型调用的模型和 token，`stats` 和 `GET /stats` 按模型算花费；网站后台 `/zh-Hans/admin` 画成图表。计划书写的 MLflow 没用）
- [x] 护栏：外部接口挂了退回快照（P26；限流和共享口令 10-21 做了；模型、NPS 公告、Neon、查询工具各有退路；11-22 退回旧公告时告诉用户）
- [x] CI：镜像 tag 带提示词版本和数据 hash（P29，11-22）；staging 环境 11-05 第一次自动部署通过（P24）。Ruff 检查、评测分数贴到 PR 评论 11-04 做了，见 [timeline/2026-11-04-ci-review.md](timeline/2026-11-04-ci-review.md)（P27、P28）
- [x] 不同的步骤可以用不同的模型（P12；10-20 做了机制 `COPILOT_STEP_MODELS`；11-22 仓库主人定默认四步用同一串模型，不专门分）
- [x] 数据快照用 Pydantic 校验（P6，11-22）。Writer 的行程说明逐句附来源（P17）、线上每一轮进 MLflow（P25）：11-22 定不做，理由写在下面完整表里，期末报告照着写；Critic 最多退回 3 轮（P16）11-22 由审查 agent 做到了
- [x] 真正互相协作的多 agent（A2、P14、P16、P38，11-22）：规划 agent + 审查 agent 和行程引擎来回商量，冻结的 30 道软要求题上调度员 7/30、多 agent 第一次 25/30（本机 4B）、26/30（Gemini），修了以后 27–29/30（Gemini 28），20 道对照题不无中生有，见 [RESULTS.md](../copilot/eval/RESULTS.md)；11-22 晚仓库主人定默认打开（`COPILOT_TEAM=0` 关掉），打开后补了“原话要说到这件事”的检查（4B 会把节奏词读成软要求）
- [ ] 路线动画导出成短视频（第一版动画 10-19 做了）。Copilot 的线上部署 11-04 做了：Modal 上分 staging 和正式，正式 https://momomojun--nps-copilot-web.us-east.modal.run ，见 [timeline/2026-11-04-modal-deploy.md](timeline/2026-11-04-modal-deploy.md)（O53、A1、P24）；11-05 Vercel 连上了正式环境（冷启动时网站原来只等 3 秒就当成 Copilot 没开，改成等 30 秒）。网站行程页的对话框 10-19 做了（O61）
- [x] 排行程等得久时的过渡界面：按真实的步骤显示做到哪了（理解需求、读公告、排路线、写说明），先给看已经认出的条件（O65；10-22 做了，见 [timeline/2026-10-22-progress-langgraph.md](timeline/2026-10-22-progress-langgraph.md)）
- [x] 在学校集群上微调本机模型（O102、O103）：12-09 Qwen3.5 4B 整条路跑通，第二版数据六套评测都不比原版差、单句快一倍多（教程 [copilot/train/README.md](../copilot/train/README.md)，成绩在 RESULTS.md）；Qwen3.5 35B-A3B 也做完（六套不变差、compare-v1 多对 2 组、单句快约三成）；12-09 Qwen4 35B-A3B 在 H200 上训完、在集群上评测，单句四套 147/152 → 150/152（多轮两套没跑成）；12-09 仓库主人定三个模型都算做完，三个模型的对比放在后台“测试和评测”页
- [ ] 照着小红书帖子排行程：把帖子里的图（路线多在图上）存下来上传给 Copilot，看图读出每天去哪，确认后排成行程（O64）
- [ ] 明星同款：中国大陆明星、更多公园（O22；10-20 查了不登录的办法：微博单条帖子要登录、中文娱乐新闻搜不到，大陆明星一条也没找到，先加了港台的 3 条：蔡明思的马蹄湾和羚羊峡谷、阎奕格的冰川点；调研记录在 archive/audit/2026-10-20/）

### 网站
- [x] 国家公园可能遇到的危险（O63，Tianyue 提议）：11-22 做了公园页的“安全”和全站 `/safety`，15 种危险、官方通报的事件、NPS 死亡统计、标了危险的景点
- [x] 营地开放季节：冬天选“露营”别排进关门的营地（10-19 审 #26 发现，交给 Huiling；10-27 写入 `lodging-seasons.ts`，任务说明 [archive/agent-briefs/10-campground-seasons.md](archive/agent-briefs/10-campground-seasons.md)）
- [x] 22 座公园新景点的 Google 评分（W72；10-21 用 Chrome 逐个打开 Google 地图补了 254 个，新加的 11 座公园 80 个；对不上的导览团、观光飞行没收）
- [x] 每天核对临时封路的定时任务改成查 Team（W68；10-20 改了，先把本机 main 更新到最新再核对）
- [x] 剩下的国家公园（W69；10-21 加了 11 座：原来列的 9 座，加上漏掉的圣路易斯拱门和 10-20 签字升格的奇里卡瓦，美国 64 座全有了）
- [ ] 机票：日期灵活时哪天、玩几天最便宜（W1，10-19 已做抽查：窗口里的周二周三、最多 6 个往返组合；不是整月每一天的价格网格）
- [ ] 租车：平台对比、口碑、取还车难易、含保险的总价（W2，10-19 加了平台差别、几个机场的取还车说明、碰撞险和责任险的区间估算；没有各平台实时总价，也没有投诉数据）
- [ ] 充电桩打卡（能用、坏了、找不到）、手机信号、山火烟雾（W8，10-19 打卡存在这台设备上；空气用 Open-Meteo / CAMS 的 PM2.5；信号只摘景点说明里写过的句子，没有覆盖地图）
- [x] NPS 道路事件（WZDx）；国王峡谷 180 号公路按日期（W66，11-21）
- [ ] 日文、韩文版（W10）
- [ ] X 等平台的热门路线（W46，X 要登录，按规则不登录，卡住）。AllTrails 步道榜（W65）已完成（10-22 公园页的“徒步”）
- [ ] 按英文官方资料核对事实时留下的待办：[archive/audit/2026-10-16/_followups.md](archive/audit/2026-10-16/_followups.md)
- [x] 旧仓库 `momomojun/NPS-guide` 和 nps-guide.vercel.app：10-20 仓库主人定放着不动，以后只做 Team
- [x] 评测查出的问题还剩的（O81）：11-22 修完；VROOM 还能少开 50 分钟以上的两条查过是车程表和节奏上限的差别，不是引擎的错

### 文档
- [x] [PROJECT.md](PROJECT.md) 有几处没跟上（10-18 改了）：“现状（2026-10-17）”的日期、阶段表里“完成，没发过版”（其实发了 0.2.0、0.2.1）、“第 10 节对应学习目标”（应为第 8 节）（R8）

## 完整清单：网站（2026-09-23 起）

### 一、最初的需求（09-23，第一个会话 13d97efa）

| # | 日期 | 要求 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| W1 | 09-23 | 机票：时间不确定时什么时候便宜，考虑不同天数、往返 | 部分完成 | `src/components/prices/price-center.tsx`、`src/lib/prices/flex-dates.ts`：日期灵活时在窗口里抽周二、周三，按 5 / 7 / 10 天查往返，一次最多 6 个组合 | 不是整月每一天的价格网格。Google Flights 和 SerpApi 都没有一次返回整张日历的接口 |
| W2 | 09-23 | 租车：哪个平台好、车多不多、投诉、取还车麻不麻烦、保险加起来贵不贵 | 部分完成 | `src/lib/prices/car-rates.ts`、`car-cover.ts`、价格页租车：Kayak / Expedia / 柜台 / 信用卡的差别，洛杉矶等机场的取还车说明，碰撞险按每天 $25、责任险按每天 $15 估总价 | 没有各平台实时总价，也没有投诉和口碑数据 |
| W3 | 09-23 | 没走完计划时，后面的行程跟着调整 | 已完成 | 拖拽、完成/跳过、按进度重排；`today-panel.tsx`、`src/lib/personal-pace.ts`（按打卡学配速和车程倍数） | |
| W4 | 09-23 | 什么景色好看：照片、Google 评分、博主怎么走、哪里拍照好看 | 已完成 | 图集（每景点最多 6 张）、`src/data/attractions/google.ts`、`creators.ts`（72 条）、`celebrities.ts`、`films.ts` | 新加的 22 座公园没有 Google 评分，见 W72 |
| W5 | 09-23 | 每座公园最具特色的地方 | 已完成 | `src/data/parks.ts` 特色介绍和片区 | |
| W6 | 09-23 | 按日期的开放变化（如德纳里冬天很多地方不开） | 已完成 | 景点开放月份、`src/data/roads.ts`（14 条季节性山路按 20 年记录）、`closures.ts`、NPS 实时公告 | |
| W7 | 09-23 | 路上花费：吃饭、油费、门票 | 已完成 | `src/components/plan/budget.ts`（门票含非居民附加费和年卡、GSA 住宿餐饮、实时油价、租车、机票） | |
| W8 | 09-23 | 安全和配套：Tesla 超充、普通充电桩，地图上有但用不了、没标出来的 | 部分完成 | NLR 快充 + 可靠度第一版（`src/lib/nlr.ts`）；充电桩打卡存在这台设备（`place-checks.ts`）；公园页 PM2.5（`src/lib/air.ts`，Open-Meteo / CAMS），指数到 101 时行程里提醒；景点说明里写过没信号的地方列在公园页 | 没有全国手机信号覆盖地图；没接 AirNow |

### 二、定位和早期决定（09-23 到 09-24）

| # | 日期 | 要求 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| W9 | 09-23 | 中文为主，面向会中文的游客（含台湾、东南亚华人） | 已完成 | `zh-Hans` / `zh-Hant`（OpenCC 台湾用语） | 后来又加了英文版 `/en` |
| W10 | 09-23 | 以后扩展到日本、韩国用户 | 没做 | `src/i18n/config.ts:1` 只写了“以后加 ja、ko” | 一直是计划 |
| W11 | 09-23 | 先自用，不做账号、不优先 SEO | 后来改主意或放弃 | 11-05 起有账号：组员 Huiling 的 #88 用 Neon Auth 登录、行程和对话存进 Neon，仓库主人在线上配好（见 [timeline/2026-11-05-neon-online.md](timeline/2026-11-05-neon-online.md)）；不登录照旧存在浏览器里 | |
| W12 | 09-23 | 首批加红杉、大峡谷、锡安、布莱斯（去过的） | 已完成 | `parks.ts`：seki、grca、zion、brca | |
| W13 | 09-23 | 路上适合中日韩、台湾、东南亚口味的餐饮补给；路上的韩超、日超、中超 | 已完成 | `scripts/build-services.mjs`（亚洲超市、亚洲餐厅）、`scripts/asian-names.mjs`、Overture 补漏 `build-asian-groceries.py`，行程页“最后补给”“落地后” | 店是按名字认出来的，页面上不分韩超 / 日超 / 中超 |
| W14 | 09-23 | 机票能不能爬 Google Flights，或者让 Claude 操控浏览器查 | 已完成 | `src/lib/prices/google-flights.ts`（自用低频抓取，缓存 6 小时，`SELF_USE_SCRAPE`） | 公开前要换 SerpApi 等正式接口（文档写了） |
| W15 | 09-23 | 等会申请 API key，之后提醒 | 已完成 | 09-28 配好 api.data.gov key；DEVELOPMENT.md 待办已勾 | key 没进仓库（查过 git 历史） |
| W16 | 09-23 / 09-24 | 在 WebWorkplace 建项目文件夹；VS Code 关了以后把文件夹改名 | 已完成 | `D:\WebWorkplace\NPS-guide` | 课程开始后复制到 `D:\LLM\Team` |
| W17 | 09-23 / 09-24 | 单独的 GitHub 仓库 park-pilot，后改名 NPS guide，“全部名字跟着改” | 已完成 | 网站、package.json、remote 都改成 NPS Guide / `momomojun/NPS-guide` | 现在的工作仓库是 `momomojun/Team`（10-16 从 NPS-guide 的 4590c45 复制，不带历史，PROJECT.md:5）。NPS-guide 仓库和 nps-guide.vercel.app 停在 10-16，之后网站的新功能（同行适合度、电影同款、时区、英文版等）只在 Team |
| W18 | 09-23 | “旅游攻略网站最主要的是地图、景点和规划”，先把基础功能做好 | 已完成 | 公园页地图+列表、行程页 | |

### 三、景点、行程和界面（09-24 到 09-27）

| # | 日期 | 要求 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| W19 | 09-24 | 每晚住哪加进行程；优化交互，尤其首页 | 已完成 | `src/data/lodging.ts`、`lodging-selector.tsx`、首页 `src/components/home/` | |
| W20 | 09-24 | 景点中英文都有，方便去 Google Maps 核对 | 已完成 | 地图标签、卡片双语，一键到 Google Maps | |
| W21 | 09-24 | 把 trail 路线画出来，别让景点看起来没路可到 | 已完成 | 334 条步道（`npm run data:trails`），行程地图画真实开车路线 | 几条 OSM 上画不出的短步道不画 |
| W22 | 09-24 | 按火爆程度排名（Google 评论数）；评论数直接截图识别存下来自用 | 已完成 | `google.ts` 手动快照，公园内热度排名 | 只覆盖 37 座公园/名胜；后加的 22 座没有，见 W72 |
| W23 | 09-24 | 界面 AI 味太重，去学好的旅游网站，要高级感、设计感，首页先来开场动画，不要一上来堆东西 | 已完成 | `src/app/globals.css`（纸色底、墨色字、砂岩红、衬线标题）、`home/intro.tsx`、全屏轮播 | 也成了长期规则 R1；11-21 照着 Wabunka 重做后开场动画去掉了，见 W78 |
| W24 | 09-24 | 标出：同车任何一人持美国居民年卡，就免非居民 $100 | 已完成 | `src/i18n/dictionaries.ts`（“同车”文案 4 处）、预算里算进去、README 附加费说明 | |
| W25 | 09-24 | 有些景点没图，每个景点多挑几张图 | 已完成 | 每景点最多 6 张（`npm run data:gallery`） | 少数景点（Buck Hill、几个洞穴导览、Deep Creek 等）Commons 上没有合适照片 |
| W26 | 09-24 | 优胜美地景点太少 | 已完成 | 优胜美地 33 个景点 | |
| W27 | 09-24 | 只给月份、天数、公园、从哪出发/回哪，就自动出攻略，连住哪都给建议 | 已完成 | `src/lib/generate-trip.ts`、`trip-wizard.tsx` | |
| W28 | 09-24 | 加黄石、红木、拉森、火山口湖、海峡群岛和西雅图附近 3 座 | 已完成 | yell、redw、lavo、crla、chis、mora、olym、noca | |
| W29 | 09-24 | 写出各公园的特别活动；景点关闭/不开放要说明情况 | 已完成 | `src/data/activities.ts`、开放情况和原因、`closures.ts` | |
| W30 | 09-24 | 住宿要考虑 Airbnb，不只酒店和园内住宿 | 已完成 | `lodging.ts` 的 `rental` 民宿区 + 按日期的 Airbnb 搜索链接；住宿偏好“民宿” | |
| W31 | 09-24 | 去黄石大多从盐湖城租车，顺路玩大提顿，要考虑 | 已完成 | 多公园行程（`nearby`）、SLC 在 `parks.ts` 的常用机场里 | |
| W32 | 09-24 | 酒店不该列成景点 | 已完成 | DEVELOPMENT.md“酒店不算景点（历史酒店放在住宿里）” | |
| W33 | 09-24 | 行程地图要有全程路线，不只第 1、2、3 天 | 已完成 | 行程地图“全程（每天一种颜色）” | |
| W34 | 09-24 | 点行程里的景点要能看到详情（好不好、值不值得去） | 已完成 | `src/components/plan/stop-details.tsx` | |
| W35 | 09-25 | 排好的行程要有一段总结描述 | 已完成 | `trip-overview.tsx`（关键数字、文字描述、要注意、每天一览）、`guide-summary.tsx` | |
| W36 | 09-25 | 行程里的时间不醒目 | 已完成 | 每天卡片左侧单独的时间列、等宽数字（按转录，未逐像素核对） | |
| W37 | 09-25 | 从行程回首页渲染很慢，还出了 issue | 已完成 | 照片直连 Wikimedia CDN、换页不平滑滚动、首页大图悬停才加载；issue 是没关干净的开发服务器 | |
| W38 | 09-25 / 09-27 | 开场动画优化（两次） | 已完成 | `home/intro.tsx`：缩短、等首图加载、可跳过 | |
| W39 | 09-25 | 加导航栏，别总往下翻 | 已完成 | 页头“公园”菜单、公园页和行程页吸顶导航、回到顶部 | |
| W40 | 09-26 | 从助手的 8 条建议里选 1、2、3、5、6：离线/PDF、公告对到行程、天气、沿途补给和充电、预算 | 已完成 | `trip-tools.tsx`（打印）、`public/sw.js`、`src/lib/alert-match.ts`、`weather.ts`、`trip-supplies.tsx`、`budget.ts` | 没选的 4（分享）后来在 #52 做了；7（多套方案对比）、8（全站搜索）没要求 |
| W41 | 09-26 | “记不记得一开始的要求”：机票和租车也要整理和获取 | 已完成（基础） | `flights-car.tsx`、`/prices` 页 | 细项缺口见 W1、W2 |
| W42 | 09-26 | 博主同款路线专区（B 站、YouTube 博主的路线、时间、评价），景点上关联博主评价 | 已完成 | `/routes` 页、`creators.ts` 72 条、景点卡片“博主怎么说” | |
| W43 | 09-26 | 什么时候去：比如 9 月底 10 月初适合去哪、不适合去哪 | 已完成 | `/when` 页、`src/lib/seasons.ts` | |
| W44 | 09-27 | 博主不只中文：日本、韩国、欧洲、美国的也要 | 已完成 | 中文 43 条，英、日、韩、欧洲和拉美博主 29 条 | |
| W45 | 09-27 | B 站：Chrome 有自动登录，试着登录读 | 后来改主意或放弃 | 改成不登录：只下载音频、本机 faster-whisper 转文字（12 个视频）+ 不登录能看的图文 4 篇；10-04 主人看过解释后说“好，继续改进” | 登录被权限检查拦了，Claude in Chrome 学校账号没开通 |
| W46 | 09-27 | 也抓推特和其他平台浏览量大的路线 | 没做 | `creators.ts:10` 只有 `"youtube" \| "bilibili"`；DEVELOPMENT.md 注意事项：X 搜索要登录、Reddit 打不开、4travel 拒绝访问 | |
| W47 | 09-27 | 实时公告要原文 + 中文翻译 | 已完成 | `src/lib/translate.ts`、`alert-translate.ts`，页面原文和译文一起显示 | |
| W48 | 09-27 | 租车、机票、油价单独做一个页面 | 已完成 | `src/app/[locale]/prices/` | |
| W49 | 09-27 | 修整仓库主页：带关键页面截图，好看易懂，容易被搜到 | 已完成 | README 截图（`npm run docs:screenshots`）、徽章、社交预览图；NPS-guide 仓库有描述和 19 个 topics | 现在的 `momomojun/Team` 仓库没有 topics，描述是课程项目 |

### 四、部署和第二批功能（09-28 到 10-03）

| # | 日期 | 要求 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| W50 | 09-28 | 部署到能在手机上看的地方；以后做微信小程序要哪些步骤 | 已完成 | Vercel 部署（README、GUIDE 第 6 节）、PWA；DEVELOPMENT.md“以后做成微信小程序” | |
| W51 | 09-28 | 访问密码：“就维持现在这样吧，反正是自己和朋友看”（不设） | 已执行 | `SITE_PASSWORD` 功能保留；PROJECT.md:76 记录 10-18 再次确认不设 | Google 评分快照不能公开展示，正式公开前要处理（文档已写） |
| W52 | 09-28 | 先做最值得的三件：行程分享/手机同步、“今天”模式、出发前下载离线地图 | 已完成 | `trip-share.tsx`（链接 `#trip=` + 二维码 + 导入导出）、`today-panel.tsx`、`offline-maps.tsx` | |
| W53 | 09-28 | 预约和许可证时间表 | 已完成 | `src/data/bookings.ts`、`src/lib/booking.ts`（开订日、.ics 日历提醒） | |
| W54 | 09-28 | 班车算进时间 | 已完成 | `src/data/shuttles.ts`、`src/lib/shuttle.ts` | |
| W55 | 09-28 | 博主路线补细节 | 已完成 | 文稿、章节、本机转写整理 | |
| W56 | 09-28 | 更多公园：拱门、峡谷地、圆顶礁、约书亚树、冰川、落基山；阿拉斯加补几座（如基奈峡湾）；加拿大班夫；园外的羚羊谷、马蹄湾、纪念碑谷、The Wave，要和国家公园隔开 | 已完成 | 这些都在 `parks.ts`；园外名胜 `kind: "site"` 分开列，写明归谁管；另加了贾斯珀、幽鹤、兰格尔–圣伊莱亚斯 | |
| W57 | 10-01 | 再多加 3–4 个公园 | 已完成 | 白沙、卡尔斯巴德洞窟、梅萨维德、石化林 | |
| W58 | 10-02 | 加入科罗拉多、俄勒冈、华盛顿州的国家公园 | 已完成 | 大沙丘、甘尼森黑峡谷（三州的国家公园都齐了） | |
| W59 | 10-03 | 榜单：每年的游客人次和逐月人数、杂志推荐（孤独星球等）+ 世界遗产/暗夜公园、国家公园按设立时间排 | 已完成 | `/rankings` 页、`src/data/visits.generated.ts`、`honors.ts`、`national-parks.ts`；公园页“档案”“人多不多” | 助手的第 3 条（景点总榜用博主路线数据）没选 |
| W60 | 10-03 | （GitHub 整理）给 NPS-guide 加 LICENSE 等前 3 条 | 已完成 | NPS-guide 和 Team 仓库都是 MIT | |

### 五、第三批（10-04 到 10-16）

| # | 日期 | 要求 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| W61 | 10-04 | B 站：找专栏图文（1）、读字幕（3）、多找中文 YouTube（4）；“B 站的还是得做，你想办法” | 已完成 | 博主路线 49 → 72 条；第 3 项改成本机语音转写（见 W45） | 只有配乐的 2 个视频转不出 |
| W62 | 10-04 | 多加公园，优先夏威夷和阿拉斯加 | 已完成 | 夏威夷火山、哈莱阿卡拉、冰川湾、卡特迈、克拉克湖、北极之门、科伯克谷（阿拉斯加 8 座都齐了） | |
| W63 | 10-04 | 整站品质对标 Awwwards / Webby / FWA，自查、反复提升 | 已完成（主观标准） | 4 轮改版：换页过渡（ViewTransition）、页头大图、目录分组、对比度达 WCAG AA、自己的 404、手机不横向撑宽、性能（地图懒加载、`cv-auto`）；Lighthouse 无障碍 96–100 | 能不能得奖无法验证；Lighthouse“最佳实践”75–79（Wikimedia 第三方 cookie） |
| W64 | 10-05 | 再加新的国家公园 | 已完成 | 尖峰石阵、大盆地、巨人柱、瓜达卢佩山、大弯、恶地、风洞、西奥多·罗斯福（西部 11 州齐了） | |
| W65 | 10-05 | 把 AllTrails 的数据做成榜单：每个景点哪条步道走的人多、认可度高 | 已完成 | 10-22 起：每座公园 AllTrails“最佳步道”页的数据整理进 `scripts/data/alltrails-parks.json`，`npm run data:alltrails` 生成 `alltrails.generated.ts`（每个徒步景点对上的 AllTrails 步道、评分、评价数、园内名次）；公园页的“徒步”按 AllTrails 热度排（`hikes-explorer.tsx`），自动生成攻略的徒步热度也看 AllTrails；对错路线的列进 `alltrails-doubtful.generated.ts` 不用 | 11-22 仓库主人确认算完成（数据是人工整理的，没有自动抓 AllTrails） |
| W66 | 10-14 | 有没有实时抓道路开放数据；做攻略时标出什么时候景点不能去（冰川点路、红杉/国王峡谷的封路） | 已完成 | 季节性山路按往年、`closures.ts` 按日期、NPS 实时公告对到景点；10-16 起两周内出发的攻略读实时公告；11-21 接上 NPS 道路事件（WZDx，`scripts/road-events-lib.mjs`）：每晚抓，核对过的路名对到季节性山路和景点，两周内出发的行程不排封着的路，公园页“实时信息”列出道路封闭，每晚记下每条山路哪天封、哪天通（以后自动补往年日期）；国王峡谷 180 号公路（Cedar Grove）加进季节性山路，开通日 9 年、关闭日 11 年 | WZDx 只覆盖网站的 6 座公园（优胜美地、红杉与国王峡谷、火山口湖、拉森、雷尼尔山、大烟山）；路名笼统，只认核对过的，对不上的只显示、不改行程 |
| W67 | 10-14 | 把所有临时封路过一遍；12 月去红杉想去 Zumwalt Meadow，要提示去不了，或在行程里直接显示热门地方去不了 | 已完成 | `src/data/closures.ts`、`src/lib/closures.ts`；出发前表单先列“这个月去不了的景点”，攻略不排并写原因 | |
| W68 | 10-15 / 10-16 | 核对能不能实时更新（“两个都做，先做实时核对”） | 已完成 | `scripts/check-closures.mjs`（`npm run check:closures`）、生成攻略读实时公告、每天 9 点的定时任务；10-20 定时任务改成查 D:/LLM/Team | 定时任务 `C:\Users\ZJ\.claude\scheduled-tasks\nps-guide-closure-check\SKILL.md` 还在跑旧目录 `D:\WebWorkplace\NPS-guide`；那里的 `closures.ts` 比 Team 的旧（Team 多了 mora-silver-falls、bibe-balanced-rock、brca-peekaboo-loop 等），报告会和现在的数据对不上 |
| W69 | 10-15 / 10-16 | 还有哪些国家公园没做 → 也要做 | 已完成 | 加了东部 7 座：大烟山、仙纳度、新河峡谷、阿卡迪亚、大沼泽地、比斯坎、干龟；首页加美国东部图；10-21 加了 11 座（含圣路易斯拱门、奇里卡瓦），美国 64 座国家公园全有了 | 还差 9 座：猛犸洞、康加里、温泉、皇家岛、航海家、印第安纳沙丘、凯霍加谷、维尔京群岛、美属萨摩亚；奇里卡瓦等总统签字（`pendingPark`） |
| W70 | 10-16 | 羚羊峡谷可以从鲍威尔湖划船进去，要注意这类情况 | 已完成 | 5 个水上玩法（Antelope Point 皮划艇、游船、马蹄湾 backhaul 等），DEVELOPMENT.md 有说明；`alternativeTo` 二选一 | 上岸那段要不要纳瓦霍许可没有定论，写成“到折返点就回头” |
| W71 | 10-16 | 明星同款：标出明星来过的地方（如 BLACKPINK 在鲍威尔湖）、同款拍照姿势、链接 ins/X 原帖 | 已完成 | `src/data/celebrities.ts`（19 条，Lisa 的鲍威尔湖标中等把握）、`celebrity-shots.tsx`；后来又加了电影同款 51 处 | 中国大陆明星一条没有（微博要登录）；黄石、锡安、拱门、夏威夷、阿拉斯加、东部公园还没有 |
| W72 | 10-16 | “提交并推送，然后把没做的给做了”：大烟山停车证算进预算、东部和新机场的租车参考价、新景点的 Google 评分 | 已完成 | 当前仓库：`budget.ts` 不算停车证；`car-rates.ts` 没有 TYS、MIA、BOS 等；`google.ts` 没有 22 座公园的条目（havo、hale、glba、katm、lacl、gaar、kova、pinn、grba、sagu、gumo、bibe、badl、wica、thro、grsm、shen、neri、acad、ever、bisc、drto）；10-21 补了 254 + 80 个景点的 Google 评分 | 停车证和 28 个机场的租车价其实已经写了，但只留在旧目录 `D:\WebWorkplace\NPS-guide` 里没提交（`git status`：M budget.ts、trip-budget.tsx、fees-manual.ts、dictionaries.ts、car-rates.ts，?? tests/fees.test.ts），Team 是从提交 4590c45 复制的，没带上。Google 评分那次会话在查的途中结束，没有存下结果。**10-18 更新**：停车证和 28 个机场的租车价搬进了 Team（PR #16），Google 评分还没做 |

### 六、和 NPS 相关的其他会话（不属于网站本身）

| # | 日期 | 要求 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| W73 | 10-09 / 10-14 | 以 NPS-guide 为蓝本做 LLMOps 课程大作业（“把 NPS 改成 LLMOps”，计划书要讲清项目本身和 LLMOps 的关系） | 已完成（课程部分） | `copilot/`、docs/COPILOT.md、PROJECT.md 阶段 1–3 完成、`copilot-v0.2.0` 已发布 | 属于 Copilot，不在网站要求范围，只记一笔 |
| W74 | 10-16 | 用 anatomy 画一个优胜美地 3D 沙盘 | 已完成（独立页面） | `D:\WebWorkplace\yosemite-sandbox\`（深浅两版 HTML），没进网站仓库 | 主人没要求放进网站；地形是按地标海拔校准的示意，不是实测高程 |
| W75 | 10-18 | 有名的游戏、动画、动漫的取景地也放进去 | 已完成 | `src/data/films.ts` 加了 18 条（游戏、动画，`kind`），开发商、制作方或主流媒体确认的才收；没收的写在 DEVELOPMENT.md | 中日韩作品没找到有官方说法的，以后再找 |
| W76 | 10-18 | 电影同款只有风景图、没有剧照 | 已完成 | 剧照不下载转存，改成点一下播放片方官方频道（或 Movieclips）的这场戏、预告片（54 条，`video`、`media-embed.tsx`） | 9 部找不到官方视频；26 部只有预告片、不确定拍到这里，按钮上写明 |
| W77 | 10-18 | 明星照片放进网页（自用和课程展示） | 已完成 | 点“在这里看原帖”用 Instagram 官方嵌入显示原帖（14 条有原帖链接） | 只给了本人主页的 5 条没有原帖可嵌 |
| W78 | 11-20 / 11-21 | 行程页太不明显、加了 Copilot 以后找半天，整页眼花缭乱；整站大改，照着 Wabunka（wabunka-lux.jp）：不只结构，设计、观感、动画、流畅度都要对齐；首页字再少一点；搜索框体现一键排行程 | 已完成 | #122（配色、4 项导航、行程页首屏是 Copilot）、#123（首页按 Wabunka 重排、内页浅色、Spectral 衬线、照片动画、全部公园页 `/parks`）、#125（首页字更少、搜索框“说一句话，一键排好整趟行程”）、第三批（双语小标签只留中文、行程页标题和分隔线统一、README 截图重拍） | 学风格，不照抄 Wabunka 的标志、图片和文案 |
| W79 | 11-21 | 首页只有上半页是深色、到“资料从哪来”突然变白，页头在深色页面上也是一条白的，这个转变合不合适；把每座公园这段时间好的、热门的活动整理出来突出，这是独特的体验 | 已完成 | 页头跟着下面那一段的深浅换颜色（`site-header.tsx`）；首页改成上半页深色看风景、下半页米色是能做的事和资料，只换一次，下半页从“这个月的公园活动”开始；新的活动页 `/activities`（按月份，限时的、热门公园的排前面），导航、页脚、手机菜单加“活动” | Wabunka 本身也是上深下浅、页头一直白；我们深色页面多，页头改成跟着走 |

### 七、长期规则和偏好

| # | 来源 | 规则 | 状态 | 证据 | 备注 |
|---|---|---|---|---|---|
| WR1 | 09-24 主人；11-20 改 | 设计不要 AI 味，有高级感：09-24 定的是纸色底、墨色字的杂志风；11-20 起照着 Wabunka（首页和大图深藏青，内页白底，哑光金，衬线字） | 已执行 | `globals.css`、GUIDE.md 约定 | 见 W78 |
| WR2 | 09-23 讨论 | 不爬小红书（没有 API、有法律风险） | 已执行 | DEVELOPMENT.md 注意事项、GUIDE.md 约定 | 是助手提的，主人接受 |
| WR3 | 10-04 起 | 不登录任何网站、不绕过拦截（B 站、AllTrails、Instagram、AAA） | 已执行 | DEVELOPMENT.md、GUIDE.md | 10-16 自报一次越界：调研时用脚本藏过 Instagram 注册弹窗，之后没再做 |
| WR4 | 09-26 起 | 博主、明星内容只转述 + 链接，不转载 | 已执行 | `creators.ts`、`celebrities.ts` 注释；README 声明 | |
| WR5 | GUIDE.md（课程阶段定的，不在本次来源的转录里） | 提交说明、PR 中英双语；main 受保护，走 PR | 已执行 | `git log` 最近的提交都是“中文 / English” | |
| WR6 | GUIDE.md / 会话中反复 | 改完网站在浏览器里看过，手机宽度也看 | 已执行（流程） | 转录里每轮都有构建版和手机宽度检查 | 无法从仓库本身核对 |
| WR7 | 09-28 | key 不进仓库、不公开 | 已执行 | `.env.local` 被忽略；在 Team 全部历史里搜不到主人贴过的那个 key | 主人 09-28 把 key 原文贴进了对话，它留在本机转录文件里 |
| WR8 | 09-23 / 09-28 | 先自用，暂不做账号；部署后不设访问密码 | 已执行 | 见 W11、W51 | |

## 完整清单：Copilot、课程作业、计划书（2026-10-11 起）

日期按太平洋时间。

### A. 课程作业本身的要求（projecctproposal.pdf、课程大纲）

| # | 日期 | 要求 | 来源 | 状态 | 证据 / 缺什么 | 备注 |
|---|---|---|---|---|---|---|
| A1 | 10-11 | 做一个端到端的 LLMOps 系统，把 LLM 接进运行流程，强调自动化、可靠、可适应 | 作业 §1、§3 目标 1 | 已完成 | `copilot/` 有理解需求 → `plan_trip` → Critic → Writer → QA 的完整链路、日志、发版；10-19 接进网站行程页的对话框，11-04 部署到 Modal（staging 和正式），11-05 Vercel 连上正式环境 |  |
| A2 | 10-11 | 从 5 个方向选一个重点（微调 / 多智能体 / API 系统 / PromptOps / 监控治理） | 作业 §2 | 已完成 | 计划书选了多智能体为主、PromptOps 为辅。10-18 加了调度员；11-22 加了真正互相协作的两个 agent（`team.py`）：规划 agent 把用户的软要求翻成引擎旋钮，审查 agent 看代码检查的结果、最多 3 轮决定怎么改或放弃，代码核对每一步、写取舍说明。同一批冻结的 30 题：调度员 7/30，多 agent 25/30（本机 4B）、26/30（Gemini），见 RESULTS.md | 11-22 晚起默认打开（`COPILOT_TEAM=0` 关掉）；本机模型同时换成 Qwen3.5 35B-A3B |
| A3 | 10-11 | 必须有简化的 CI/CD：自动测试、版本管理、部署 | 作业 §2、目标 3 | 已完成 | `.github/workflows/ci.yml`（网站检查、pytest、3 组回放评测门禁、镜像构建冒烟）、`release.yml`（按 `copilot-v*` tag 发版到 GHCR、拉回再测、建 Release）；已发 `copilot-v0.2.0`、`copilot-v0.2.1` | “部署”只到发布镜像 + 本机 docker compose，没有线上环境 |
| A4 | 10-11 | 模型生命周期管理和部署的最佳实践 | 目标 2 | 已完成 | 代码版本、提示词版本（文件 + hash）、数据版本（内容 hash，11-22）、镜像 tag、两种回滚都演示过（RESULTS.md） | 见 P9、P33 |
| A5 | 10-11 | 评估系统性能和运行稳健性 | 目标 4 | 已完成 | 281 条评测、十组回放门禁、模型对比、Writer 忠实度、LLM 当裁判（P20）、回答问题的对照实验（P35 的 A/B）、漂移测试（P36）、故障和混沌测试（P37） | 还差“完整系统”那组对照，见 P35 |
| A6 | 10-13 | 交 1–2 页 proposal（标题、成员联系方式、问题和动机、架构和重点、CI/CD 计划、工具数据集和预期结果） | 作业 §4、模板 | 部分完成 | 文件写好了（2 页，9 节齐）；12-04 已在 [ADR.md](ADR.md) 补齐《计划书 vs. 最终实装决策对照表》回应架构偏差 | 提交状态待仓库主人最终确认；见 P2–P4 |
| A7 | — | 11 月 5 日起每周 scrum 汇报 | 大纲第 9–13 周 | 已完成 | `npm run scrum` 自动整理草稿；12-04 已将 2026-11-05 至 2026-12-03 共 5 周周报（含第 4、5 周状态汇报产出）全部同步到 `docs/scrum/` |  |
| A8 | — | 12 月 10 日项目演示 | 大纲第 13 周 | 部分完成 | 演示界面（网站对话、`/admin`、`/admin/evals`）和 6 分钟演示剧本 + 期末报告提纲（[DEMO.md](DEMO.md)）已就绪 | 待 12 月 10 日现场演示与最终报告提交 |
| A9 | 10-13 | 1–3 人团队协作 | 作业、10-13 仓库主人 | 已完成 | 协作者 JadenChen10、huilingfu95-source 已加；Huiling 完成 Neon 登录存档（PR #88）并承担数据侧汇报，Tianyue 提出安全模块（O63）并承担网站侧汇报与 Scrum 协调，均已写入 [ADR.md](ADR.md)、[PROJECT.md](PROJECT.md) 及周报 |  |

### B. 计划书承诺的内容（Project_Proposal_NPS_Guide_Copilot）

| # | 日期 | 承诺 | 来源 | 状态 | 证据 / 缺什么 | 备注 |
|---|---|---|---|---|---|---|
| P1 | 10-13 | 按模板 1–9 节写、2 页以内 | 计划书 | 已完成 | PDF 2 页 | |
| P2 | 10-13 | 团队成员和分工（Jun：数据、agent、CI/CD；Tianyue：评测、指标、监控；第 3 人：部署） | 计划书 §2 | 已完成 | 仓库内 [ADR.md](ADR.md) 与 [PROJECT.md](PROJECT.md) 已明确三人实际分工与各自产出（Jun Zhai / Tianyue Chen / Huiling Fu） | |
| P3 | 10-13 | 计划书里的数字（48 座公园、768 个景点） | 计划书 §3 | 改主意或放弃（已更新） | 实装扩展至 64 座美国国家公园（+ 加拿大 3 座、园外 4 处）、987 个景点、1,996 条知识条目；偏差已在 [ADR.md](ADR.md) 说明 | |
| P4 | 10-13 | 计划书要和实际做法一致 | 助手 10-13、10-18 两次建议 | 已完成（ADR 说明） | 按仓库主人“先做实项目、在报告解释演进”的决定，已在 [ADR.md](ADR.md) 给出全部决策对照表与实测依据 | |
| P5 | 10-13 | 把 NPS Guide 数据导出成 JSON 快照 | §4 数据管理 | 已完成 | `copilot/contracts/parks.json`、`airports.json`、`knowledge.jsonl`（1600 多条），`npm run copilot:contracts` 生成，测试检查是不是最新 | |
| P6 | 10-13 | 快照用 Pydantic 做 schema 校验 | §4 | 已完成 | `TripRequest`/`TripResult` 用 JSON Schema 逐字段报错；11-22 `copilot/nps_copilot/snapshot.py` 用 Pydantic 校验数据快照（公园、机场、景点、回答问题用的资料、各地叫法）：字段和类型，以及前后对不对得上（常用机场在机场表里、顺路的公园存在、景点 id 以公园开头、id 不重复、时区是真的）。`serve` 启动时验、坏了起不来；`python -m nps_copilot check-data`；CI 的 `tests/test_snapshot.py` 故意弄坏几种都能拦下 | 第一次跑就查出一处规则写严了：科伯克谷从机场开车 0 分钟是对的（出发城镇 Kotzebue 就是机场所在地） |
| P7 | 10-13 | 切块、做 embedding、存进 Chroma（向量检索） | §4、§7 | 已完成 | 10-22 做了对照实验：Chroma + bge-m3（本机 Ollama）的向量检索，48 个问题前 5 条找到 0.92，关键词 BM25 0.81，英文问题 0.81 对 0.56（RESULTS.md）；Copilot 照旧用 BM25，换不换等仓库主人定（部署的地方要有嵌入模型、多轮对话要重录）；11-11 做完向量检索（PR #102）：Gemini 嵌入（gemini-embedding-2，768 维）存进 Neon 的 pgvector（没用 Chroma：Modal 上没有本机嵌入模型，Neon 已经开着），48 题前 5 条 1.00、第 1 条 0.88，关键词 0.81 / 0.46；单用按意思找比和关键词合起来好，Modal 上设成 `COPILOT_RETRIEVAL=vector`，出错退回关键词（`vectors.py`，RESULTS.md）。**线上在用**（11-13 起，copilot-v0.5.0）：1996 条资料都有向量；正式环境 `/health` 是 `retrieval: vector`，仓库主人在正式网站问的三句，后台“最近的对话”都是按意思找到的（0.35–1.2 秒，第一句多半是 Neon 休眠后唤醒），没有退回关键词 | |
| P8 | 10-13 | 每晚刷新 NPS 公告 | §4、§6 | 已完成 | 关闭信息还是手动维护的 `src/data/closures.ts`；`npm run check:closures` 只在本机定时任务里每天报告、不改数据、不在 CI 里；10-19 能抓快照、模型提取了（`npm run alerts:fetch`、`python -m nps_copilot alerts`），每晚自动跑和接进排行程还没做；10-19 GitHub 每晚抓一次（`alerts-nightly.yml`），新的关闭公告开 issue；模型提取在本机跑，没有自动接进数据；10-19 每晚在 GitHub 上用 Gemini 只读新的、改过的公告，issue 里列出模型找到的景点；聊天时要去的公园今天没读过就现读；10-20 每晚抽查模型、提议改 `closures.ts`（人开 PR 合并）、网站行程页也用模型提取的结果 | PROJECT.md“下一步”第 2 条 |
| P9 | 10-13 | 每份快照有内容 hash，每个回答记下用的哪份数据 | §3、§4 | 已完成 | 11-22：`copilot/nps_copilot/data_version.py` 按内容给网站数据、给 Copilot 的资料、各地叫法算 hash（换行统一，Windows 和镜像里一样），合成 12 位数据版本；每轮日志记 `data`（镜像里还记 `build` 提交号），排行程时记下交给引擎的公告关闭清单（哪天读的、hash、几条）；`/health`、`version`、评测报告、MLflow 都有 | `TripResult.engine.version` 还是写死的 "1"（引擎代码的版本由提交号管） |
| P10 | 10-13 | Provider 抽象 + 测试用的 mock provider（不需要密钥） | §4、§6 | 已完成 | `providers.py`：Ollama、Replay、Recording、Scripted；CI 用回放 | |
| P11 | 10-13 | 一个低成本商业 API 模型 + 一个开源模型（Ollama）对比，按配置切换 | §4、§7 | 已完成 | 10-19 起加了 Gemini、OpenAI、Groq、OpenRouter、DeepSeek 的 Provider，按配置切换（`COPILOT_PROVIDER`、`COPILOT_STEP_MODELS`）；读公告、摘条件、调度员、回答问题都和本机 4B 比过，五轮对照（10-19 到 10-28，RESULTS.md）；现在默认免费的云端模型在前、本机兜底 |  |
| P12 | 10-13 | 每个 agent 可以用不同的模型 | §4 | 已完成 | `COPILOT_STEP_MODELS`（`providers.py`）支持 `dispatch`/`intake`/`qa`/`agent`/`team_plan`/`team_review`/`writer` 全 7 步按步路由，后台显示换了哪几步；12-04 用 `eval/routing.py` 在 `soft-v1` 跑完 6 组路由对照实验（`dispatch/intake=4B` + `team_plan/team_review=Gemini` 省 54.4% 成本且保持 28/30，+`35B` 达 29/30 且 P50 快 43.4%，见 RESULTS.md） | 默认仍用同一容错链，按需通过环境变量切换路由 |
| P13 | 10-13 | 提示词进仓库、有版本，每次评测记下提示词版本 | §4 | 已完成 | `prompts/intake_v1.txt`、`intake_v2.txt`、`writer_v1.txt`、`qa_v1.txt`，`defaults.json`，环境变量切换；日志和 Release 记 hash | 计划书写 YAML，实际是 txt |
| P14 | 10-13 | LangGraph 编排 5 个 agent（Intake、Retriever、Planner、Critic、Writer） | §4、§5 | 已完成 | 一轮对话按 LangGraph 8 节点流程图跑（`graph.py`）：`understand → (dispatch | legacy) → team_plan → plan_trip ↔ team_review (≤3 rounds) → finalize → finish`，状态存入 SQLite 检查点；规划 agent、确定性行程引擎与审查 agent 条件回退边均已是一级节点（12-04）；Search Agent 负责多步检索与工具查询 | |
| P15 | 10-13 | Planner 能调用 search_attractions、is_open、drive_time 和行程引擎 | §4 | 已完成 | 10-21：`is_open`、`drive_time`、`search` 三个查询工具（`src/lib/copilot/lookup-tool.ts`），回答问题时由代码认出要查什么再调用；排行程还是 `plan_trip` | PROJECT.md 阶段 1 备注 |
| P16 | 10-13 | Critic 把问题退回 Planner，最多 3 轮 | §4 | 已完成 | 11-22 由审查 agent 做到：代码按用户的软要求逐条检查（`soft-check-lib.mjs`），没做到的交给审查 agent，它从固定动作里选（换轻松节奏、去掉或加回景点、合并住处、放弃这条），代码照做重排，最多 3 轮，只留检查结果更好的版本；`critic.py` 原来的“只改一次节奏”在没打开多 agent 时照旧 | 11-22 上午曾定不做（引擎确定、同样条件排几遍一样）；下午做多 agent 时发现，有了软要求旋钮，每一轮改的是条件本身，几轮之间结果会不同，于是改成做 |
| P17 | 10-13 | 每条事实都附来源 / 回答带引用 | §3、§4 | 改主意或放弃 | 回答问题：模型要说用了哪几条资料，回答下面列出处，说找到了却没给出处的按对不上处理；行程说明：模板只用排行程的结果写，模型写的逐条核对时间、数字、景点名，对不上整段换回模板（不会编）；网站行程页每一站有“资料出处”（官网、公告、班车时刻、核对日期，10-27） | 11-22 定聊天里的行程说明不逐句加脚注：事实已经由“只用结果 + 逐条核对”保证，出处在网站行程页每一站上看得到，展示时演示这个 |
| P18 | 10-13 | 约 150 条中英文评测集，约 30% 对抗样例 | §7 | 已完成 | 一共 281 条（其中英文 41 条）：单句 `intake-v1` 25、`holdout-v1` 40、`holdout-v2` 70（10-28，先冻结期望再跑，约四成刁难：不存在的日期、提示注入、不是排行程的话、打错字、多机场城市）、`regional-v1` 17；多轮对话 37；回答问题 `retrieval-v1` 48、`agent-v1` 44 | holdout-v1、v2 看过失败修过以后都算开发集，再要没见过的得另写一批 |
| P19 | 10-13 | 确定性约束检查器给回答打分 | §4、§8 | 已完成 | `copilot/eval/plan_quality.py`（排太满、关门、赶不上班次、临时关闭）、Critic | |
| P20 | 10-13 | LLM-as-judge 评有没有依据 | §4 | 已完成 | 10-20：`eval/judge.py` 回放三组多轮对话，把每次回答问题的资料和回答交给裁判（`judge_v1`），GPT-4.1 mini、Gemini 两个裁判交叉打分，加 8 条校准题；代码检查（数字、时间）照旧在线上用 | |
| P21 | 10-13 | FastAPI 接口 | §4 | 已完成 | `copilot/nps_copilot/api.py`：`/health`、`/sessions`、`/sessions/{id}/messages`；网站另有 `POST /api/copilot/plan` | 计划书写 `/plan`，名字不同 |
| P22 | 10-13 | Streamlit 演示界面 / demo UI | §4、§8 | 已完成 | 改成了网站行程页的对话框（10-19），不做 Streamlit | |
| P23 | 10-13 | Docker Compose | §4 | 已完成 | `copilot/docker-compose.yml`、`.ollama.yml`、`.gpu.yml`、`Dockerfile` | |
| P24 | 10-13 | 部署到 staging（AWS Academy 或 Render） | §4、§6 | 已完成 | 11-05 第一次 staging 自动部署（#90 合并的提交 97f41ae）核对通过，https://momomojun-staging--nps-copilot-web.us-east.modal.run ；11-04：Modal 的 `staging` 环境（main 上 Copilot 的代码变了就构建、冒烟、推 `main-<提交>` 镜像、部署、核对 `/health` 的 build，`copilot-staging.yml`）和正式环境（发版后部署同一个镜像、可以手动回滚，`modal-deploy.yml`）；部署文件 `deploy/modal/app.py` | 没用 AWS / Render：Hugging Face Docker Space 改成付费，按仓库主人 11-02 的决定用 Modal |
| P25 | 10-13 | MLflow 追踪每一步（token、费用、延迟、工具调用、Critic 退回） | §4、§7 | 改主意或放弃 | 评测（单句、多轮、读公告、检索、会自己查）记到本机 MLflow（`COPILOT_MLFLOW=1`，`eval/tracking.py`，10-22；11-22 起参数里有数据版本）；线上每一轮记在 JSONL 日志（模型、token、花费、耗时、工具调用、Critic 改没改、数据版本），`stats` 统计、网站后台 `/admin` 画图、计费总账 | 11-22 定线上不接 MLflow：Modal 上没人用会关机，另开一台 MLflow 服务器要花钱，内容和后台重复；期末报告写“线上监控用自建后台” |
| P26 | 10-13 | 护栏：没查到来源不说开没开、输入校验、限流、外部 API 挂了退回缓存快照 | §4 | 已完成 | 输入校验、提示注入没得逞（holdout 两组、12-06 blind-v1 注入题），**12-06 新增线上 HTTP 入口 Prompt 注入前置护栏（`guard.detect_injection` + `api.py` + `monitor.log_guard_block`）并在 `/admin` 统计**；10-21 限流和共享口令（`guard.py`）。外部服务挂了的退路：模型出错按顺序换下一个、最后本机；写说明的模型出错或对不上退回模板；NPS 公告接口挂了用上次读的关闭清单（超过 3 天不用，退回网站整理的 `closures.ts`）；Neon 挂了或太慢退回关键词找资料；查询工具出错返回空、说查不到。11-22 补上：退回旧公告时在行程说明最后告诉用户按哪天的公告排的（`writer.alerts_notice`） |  |
| P27 | 10-13 | 每个 PR：Ruff lint、mock pytest、数据快照校验、工具契约测试 | §6 | 已完成 | pytest、契约测试（`tests/copilot-plan.test.ts`、契约文件是否最新）都有；11-04 加了 `ruff check copilot`（`copilot/pyproject.toml`），第一次跑就查出两处正则的真 bug；另有 CodeRabbit 的 AI 审查（`.coderabbit.yaml`） | |
| P28 | 10-13 | 改了提示词/agent/模型/数据的 PR 跑评测门禁，分数表贴到 PR 评论 | §6 | 已完成 | 每个 PR 跑八组回放门禁（不能低于基线），报告上传为 artifact；11-04 起 `copilot/eval/pr_summary.py` 把成绩表贴到 PR 评论（一条、每次更新）和 CI 摘要页；改提示词还是要本机重录，只改了几次调用的可以 `--fill` 补录 | |
| P29 | 10-13 | 合并到 main 时构建镜像（tag = git SHA + 提示词版本 + 数据 hash）、推 GHCR、部署 staging、冒烟；回滚 = 重新部署上一个 tag | §6 | 已完成 | 改成推 `copilot-v*` tag 时发版：测试、门禁、构建、冒烟、推 GHCR、拉回再冒烟、建 Release；回滚演示过（0.2.1 → 0.2.0 → 0.2.1）；11-22 起发版和 staging 都多打一个 `sha-<提交>-p<提示词>-d<数据>` 标签，冒烟测试核对镜像里的数据版本和这次提交一样 | 合并到 main 时构建、部署 staging 是 11-04 做的（`copilot-staging.yml`） |
| P30 | 10-13 | 每晚定时：刷新公告 → 重建索引 → 重跑评测 → 分数漂移自动开 issue | §6 | 已完成 | 10-20：`alerts-nightly.yml` 每晚读完公告用同一串模型抽查 26 条标好答案的公告（`eval/alerts.py --chain`），低于 `baseline-alerts-canary.json` 开 `alerts-quality` issue；提议改 `closures.ts`、发布关闭清单给网站。没有“重建索引”这一步：资料（`copilot/contracts/`）跟着代码走，改数据的 PR 里跑 `npm run copilot:contracts` | |
| P31 | 10-13 | 交付物：仓库、带 demo UI 的 Docker 服务、CI/CD、评测报告、期末展示 | §8 | 部分完成 | 仓库、Docker 服务、CI/CD 有；演示界面是网站行程页的对话框（10-19，代替 Streamlit，见 P22），Copilot 部署在 Modal（11-04）；`copilot/eval/RESULTS.md` 是过程记录，期末报告和展示还没做 |  |
| P32 | 10-13 | 每个回答能追溯到模型、提示词、数据版本 | §8 目标 1 | 已完成 | 每轮日志有 Copilot 版本、提示词 hash、每次模型调用的模型名（`calls`）、数据版本（11-22）、镜像提交号 |  |
| P33 | 10-13 | 提示词、模型、数据都有版本；镜像打 tag；能回滚 | §8 目标 2 | 已完成 | 提示词、代码、镜像有版本，两种回滚都演示过；11-22 数据也有了版本（内容 hash），镜像标签里带着 |  |
| P34 | 10-13 | 回归注入测试：故意合进更差的提示词、更弱的模型、坏数据，证明门禁都能拦住 | §8 目标 3 | 已完成 | `copilot/eval/injection.py`（11-22）一次放进 8 种更差的东西：更差的提示词（intake v2）、更弱的模型（Qwen3 4B、Qwen3.5 9B 的录音）、4 种坏数据（字段改名、时区写错、机场不存在、景点 id 重复），门禁全部拦下，对照组放行；CI 和发版每次都跑，结果在 RESULTS.md |  |
| P35 | 10-13 | 对照实验：(A) 单个提示词的 LLM、(B) 只加检索、(C) 完整系统；指标：约束违规率、依据性、recall@5、Critic 轮数、p50/p95 延迟、每次请求成本 | §8 目标 4 | 已完成 | 回答问题这条路（11-11）：A 不给资料 / B 关键词 / C 按意思找，同一个模型，有答对率、引用、recall@5、耗时、每千次成本；排行程这条路（11-22，`copilot/eval/planners.py`、`scripts/compare-planners-lib.mjs`）：30 条请求，A 模型直接排 / B 模型 + 景点资料 / C 行程引擎，同一套规则打分：全对的行程 40% / 63% / 83%，每 100 站违规 11.7 / 7.8 / 2.6，A 每 100 站有 41 站对不上景点库，耗时 p50 1.5 s / 1.5 s / 0.03 s、p95 2.2 s / 2.2 s / 0.18 s，每千次 $0.40 / $0.81 / $0；另有调度员开关、会自己查 / 找一次就答的对照（RESULTS.md） | 依据性（P20 模型打分）、约束违规率（行程质量评测）分别在别处；Critic 轮数：多 agent 打开时审查 agent 最多 3 轮，软要求评测里大多数题第一版就做到、不用改（见 P16、RESULTS.md） |
| P36 | 10-13 | 漂移测试：插入一条新的关闭公告，量回答多久能反映出来 | §8 | 已完成 | 依赖 P810-19：`tests/copilot-plan.test.ts` 和 `test_alerts.py` 的漂移测试，塞一条新的关闭公告，下一次提取后的行程就不排这个景点、说明里说是公告说的；“多久反映出来”取决于本机多久跑一次提取，还没量；10-20 `copilot/scripts/drift_timing.py` 量了时间：以前 11–16.5 小时，现在问的时候当场读约 4–5 秒，最晚 6 小时 | |
| P37 | 10-13 | 故障测试：模型超时、NPS API 宕机 | §8 | 已完成 | 10-20：`tests/test_faults.py`（超时、额度用完、服务忙、乱码、NPS 接口挂了、行程引擎拒绝），修了摘条件不接住模型出错的问题；`eval/conversation.py --chaos` 混沌测试 | |
| P38 | 10-13 | 主重点多智能体编排，次重点 PromptOps / 自动评测 | §5 | 已完成 | 次重点做到了；主重点 11-22 加了规划 agent + 审查 agent 的协作，有冻结评测集和对照成绩（见 A2、P14、P16） | |

### C. 仓库主人提的要求和做的决定（按时间）

| # | 日期 | 要求（简述） | 来源 | 状态 | 证据 / 缺什么 | 备注 |
|---|---|---|---|---|---|---|
| O1 | 10-11 | 分析老师的作业要求，起草问老师的消息（组员怎么定、主题能不能换） | 仓库主人 | 已完成 | 聊天里给了分析和英文消息草稿 | 不需要仓库产物 |
| O2 | 10-13 | 以 NPS-guide 为蓝本完成这个项目，先写计划书（1–3 人，现在 2 人） | 仓库主人 | 已完成 | 计划书 docx/pdf | 项目本身见 A、B |
| O3 | 10-13 | 计划书要真的按老师的要求写，看得出和 LLMOps 的关系；讲清选了哪个重点、老师原文怎么说、每节怎么写 | 仓库主人 | 已完成 | 计划书 §3、§4（按生命周期列）、§8（对应 4 个学习目标） | |
| O4 | 10-13 | 第 3 节既要讲项目在做什么，也要讲和 LLMOps 的关系 | 仓库主人 | 已完成 | 计划书 §3 四段 | |
| O5 | 10-13 | 全文翻译给我 | 仓库主人 | 已完成 | 聊天 | |
| O6 | 10-13 | 计划书先不改；问 NPS 项目适不适合、加入 LLM 是否可行 | 仓库主人 | 已完成（决定） | 结论写进 PROJECT.md“做过的决定 / LLM 的角色”：LLM 听懂和解释，不替换算法 | 之后一直没回头改计划书，见 P4 |
| O7 | 10-15 | 新建仓库 Team 放 NPS-guide 的内容（公开、只复制文件不带历史） | 仓库主人 + AskUserQuestion | 已完成 | `momomojun/Team` 公开；首个提交 `27649b9 Import NPS Guide as the base` | |
| O8 | 10-15 | 邀请队友（给了 huilingfu95 的邮箱） | 仓库主人 | 已完成 | 协作者 huilingfu95-source、JadenChen10 | |
| O9 | 10-16 | Team 项目放在 `D:\LLM` 下 | 仓库主人 | 已完成 | `D:\LLM\Team` | |
| O10 | 10-16 | 排行程时考虑家庭、小孩、老人、轮椅能不能去、有没有危险（4 类人都要；不适合的不排、要注意的提醒；871 个景点全部标） | 仓库主人 + AskUserQuestion | 已完成 | PR #1；`src/data/suitability/`、`src/lib/suitability.ts`、公园页筛选 | |
| O11 | 10-16 | 把发现的几处数据问题也修了（利潘点关闭、Nisqually Vista、Myrtle Falls、Grandview、熊湖），推送开 PR | 仓库主人 | 已完成 | `3d43128`；`closures.ts` 有 `grca-lipan-point` | |
| O12 | 10-16 | 部署到 Vercel；网址就用 team-peach-five.vercel.app | 仓库主人 | 已完成 | https://team-peach-five.vercel.app ，`main` 自动部署 | |
| O13 | 10-16 | 提供了 api.data.gov 的 key | 仓库主人 | 已完成（按规则处理） | 助手没有代填，让仓库主人自己在 Vercel 和 `.env.local` 设；git 全部历史里没有这个 key | 是否已在 Vercel 设好并 Redeploy，从仓库看不出来 |
| O14 | 10-16 | 做英文版，课程展示用，按英语母语写、不要纯翻译（全部做分三批、英制、按英语读者改写） | 仓库主人 + AskUserQuestion | 已完成 | PR #2；`/en`、`src/i18n/en/`、`docs/ENGLISH.md` | |
| O15 | 10-16 | 明星同款放到博主路线页里能看到 | 仓库主人（排队消息） | 已完成 | `016deb9`；路线页三栏 | |
| O16 | 10-16 | 也做电影同款（像纪念碑谷的阿甘正传） | 仓库主人 | 已完成 | `src/data/films.ts` | |
| O17 | 10-16 | 推送开 PR；纯中文的博主频道名用拼音或音译，带英文的只留英文 | 仓库主人 | 已完成 | PR #2；`5c8dba1`（如“田树睿源”→ Tianshu Ruiyuan） | |
| O18 | 10-16 | 英文按英文原始资料写；中英不一致要查清谁对（英文界面以 NPS 官网等英文资料为准） | 仓库主人 | 已完成 | PR #3：59 座公园和名胜逐座核对，记录在 `docs/archive/audit/2026-10-16/` | `_followups.md` 里交给主线的施工延误、次要关闭等还没处理（PROJECT.md 下一步第 5 条） |
| O19 | 10-16 | 所有 PR、commit 和各种描述都中英双语 | 仓库主人（排队消息） | 已完成 | 规则之后的提交和 PR #3–#15 标题都是双语 | 规则提出前的 14 个提交（PR #1、#2）只有中文；GitHub 自动生成的合并提交是英文默认格式 |
| O20 | 10-16 | 接着另一个模型的工作做；对话和全部工作写进文档，方便以后别人从 GitHub 接手 | 仓库主人 | 已完成 | `docs/PROJECT.md` 时间线、`docs/archive/LLMOPS_WORK_LOG.md`、`docs/archive/agent-briefs/` | PROJECT.md 有几处没跟上：小标题“现状（2026-10-17）”、阶段表写“完成，没发过版”（其实发了 0.2.0、0.2.1）、“第 10 节对应学习目标”（应为第 8 节） |
| O21 | 10-16 | 电影、电视剧多找出名的，最好配图 | 仓库主人 | 已完成 | 27 → 51 处，每处有 Commons 实景照片（`npm run data:film-photos`） | |
| O22 | 10-16 | 明星同款太少、帖子链接不对；去 Instagram 和 Twitter 找更多大牌明星的帖子 | 仓库主人 | 部分完成 | 11 → 19 条，原有链接用公开 embed 页核对过；没到目标数量（搜索额度用完），中国大陆明星一条没有；没有登录 Instagram / X（遵守“不登录”规则） | PROJECT.md 时间线有记 |
| O23 | 10-16 | 明星名字不要只写中文译名，带上英文名 | 仓库主人 | 已完成 | `celebrities.ts` 有英文名和一句“是谁”（`whoZh`） | |
| O24 | 10-16 | 时区：跨州、跨时区，羚羊峡谷和佩吉按什么时间计时，提醒手机时区可能不对 | 仓库主人 | 已完成 | `src/lib/time-zone.ts`、`src/data/time-notes.ts`、公园页“时区” | |
| O25 | 10-16 | 把做好的整理好提交 PR | 仓库主人 | 已完成 | PR #3 | |
| O26 | 10-16 | 网页搜索额度为什么用得快；帮我加到 500 | 仓库主人 | 已完成 | `C:\Users\ZJ\.claude\settings.json` 里 `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION=500` | |
| O27 | 10-16 | 额度快用完前把工作交接好、写好文档 | 仓库主人 | 已完成 | `docs/GUIDE.md` 第 8 节、自动记忆 `handoff-before-search-quota.md` | |
| O28 | 10-16 | 开始加 LLM / LLMOps 的内容；评价另一个模型做的、要改什么、下一步做什么，全部记录 | 仓库主人（排队消息） | 已完成 | PROJECT.md“早期本地模型实验的评估”“LLMOps 分阶段计划” | |
| O29 | 10-16 | 模型是否还需要换 | 仓库主人 | 已完成 | 后来比了 3 个模型，定 Qwen3.5 4B（见 O33） | |
| O30 | 10-17 | 第 1 步：契约和 `plan_trip` 工具 | 仓库主人 | 已完成 | PR #4；`copilot/contracts/`、`src/lib/copilot/` | 查询工具 10-21 做了（P15） |
| O31 | 10-17 | 第 2 步：Python Copilot、CI | 仓库主人 | 已完成 | PR #5；`copilot/nps_copilot/`、`ci.yml` | |
| O32 | 10-17 | 再下载个更好的模型试试；测试多种复杂情况 | 仓库主人 | 已完成 | Qwen3.5 9B 对比；`holdout-v1` 40 组（27/40 → 修后 37/40），RESULTS.md | |
| O33 | 10-17 | 告诉我哪个模型更好，之后就用它 | 仓库主人 | 已完成 | 默认 `qwen3.5:4b-q4_K_M`（PROJECT.md“模型”） | |
| O34 | 10-17 | 删掉 Qwen3 4B，留 Qwen3.5 4B 和 9B，然后推送 | 仓库主人 | 已完成 | 实验目录的 Ollama 里只剩 qwen3.5 4b / 9b（删除命令由仓库主人自己运行）；PR #5 | |
| O35 | 10-17 | 讲清 Copilot 阶段 1、2 做了什么；为什么有这么多分支；GitHub 的 4 个检查是干什么的 | 仓库主人 | 已完成 | 聊天解释 | |
| O36 | 10-17 | 第 3 步：Docker、发版、回滚、监控 | 仓库主人 | 已完成 | PR #6；`Dockerfile`、`release.yml`、`monitor.py`、提示词版本 | |
| O37 | 10-17 | 第 3 步看不懂，当初学者慢慢讲；PR 没通过测试要修 | 仓库主人 | 已完成 | 聊天解释；PR #6 修好后 5 项检查全过 | |
| O38 | 10-17 | 繁简对照表不一定对：香港、台湾、新加坡、马来西亚用词不一样 | 仓库主人 | 已完成 | `copilot/scripts/regional_names.py`、`nps_copilot/data/regional_names.json`、`regional-v1` 17 组门禁 17/17 | 网站本身的繁体版仍按台湾用语，助手说是另一件事，没做 |
| O39 | 10-17 | Ollama 是什么、别人没有 Ollama 怎么办 → 做 Ollama 一键启动 | 仓库主人 | 已完成 | `docker-compose.ollama.yml`、`docker-compose.gpu.yml`、预热 | |
| O40 | 10-17 | 组员想运行和改这个项目要怎么做 | 仓库主人 | 已完成 | `docs/GUIDE.md` | |
| O41 | 10-17 | main 分支保护（仓库主人在网页上设，让助手检查） | 仓库主人 | 已完成 | API 读到：必须走 PR、0 人批准、3 项必需检查、禁 force push 和删除 | |
| O42 | 10-17 | 文档太散，集中放一处 | 仓库主人 | 已完成 | PR #7：README 目录 + GUIDE / PROJECT / DEVELOPMENT / COPILOT / ENGLISH + RESULTS + archive | |
| O43 | 10-18 | 发第一个版本 | 仓库主人 | 已完成 | Release `copilot-v0.2.0`（GHCR 镜像公开） | |
| O44 | 10-18 | 删掉已合并的分支（并打开合并后自动删除） | 仓库主人 | 已完成 | GitHub 上只剩 `main` 和没合并的 `feature/lodging-seasons`；`delete_branch_on_merge=true` | 本机还留着 `docs/rollback-demo-0.2.1`、`feature/copilot-qa` 两个已合并的本地分支 |
| O45 | 10-18 | 网站不设访问密码 | 仓库主人 | 已完成（决定） | PROJECT.md“数据和文字” | Google 评分快照公开展示的条款风险已记下 |
| O46 | 10-18 | 北美最高峰用回正式名称 Mount McKinley，所有语言都改 | 仓库主人 | 已完成 | PR #8；中英各 7 处，公园名不变 | |
| O47 | 10-18 | 梅萨维德崖居导览：婴儿能去但要强调背着；累的路线带老人也照排并标出；两种都请用户“一定要考虑万分” | 仓库主人 | 已完成 | PR #9；`carrierUnder`、`seniorsSerious`、深红底“请务必慎重考虑”，Copilot 结果里 `familySerious` | |
| O48 | 10-18 | 下一步：发 0.2.1、演示换镜像回滚 | 仓库主人 | 已完成 | Release `copilot-v0.2.1`；`copilot/scripts/rollback_demo.py`；RESULTS.md | |
| O49 | 10-18 | 命令在哪里运行；我想自己试规划行程 | 仓库主人 | 已完成 | 开了终端对话；GUIDE.md 第 4 节 | |
| O50 | 10-18 | 试用后“非常不行”：听不懂明天、反复追问、住机场、不会回答问题……要修 | 仓库主人 | 已完成（第一批） | PR #12；那段对话写进 `copilot/tests/test_pipeline.py` | |
| O51 | 10-18 | 修法是训练还是加规则？37/40 不就是没过吗？ | 仓库主人 | 已完成（解释） | 聊天；RESULTS.md 记了 H05、H20、H38 | |
| O52 | 10-18 | H05、H20、H38 先不修，规则不要加太多 | 仓库主人 | 已完成（决定） | PROJECT.md“暂时不修的”；门禁仍是不低于 37/40 | |
| O53 | 10-18 | 行程做成动画：只在第一次看到、改了行程时播 | 仓库主人 | 部分完成 | 10-19 第一版：行程地图的路线动画（`route-tour.ts`、`park-map.tsx`），第一次排出、Copilot 改了行程时自动播，只播变了的天，可以暂停、跳过、重播；10-20 仓库主人说“动画做好一点”，加了章节字幕、彗星拖尾、到站停顿和编号牌子、只突出当天、全程总结，按 frontend-design 技能收过一遍；10-20 又改成镜头跟着车走（进站减速拉近、长途加速拉远，一天开完回看全程），放慢到 4 天约 70 秒；讲解版（全屏、逐站讲解、朗读）能拖进度条、上一段 / 下一段、调倍速；导出短视频仓库主人 10-20 说先不做 | |
| O54 | 10-18 | 第二批：能回答问题 | 仓库主人 | 已完成 | PR #14；`knowledge.jsonl`、`qa.py`、`prompts/qa_v1.txt` | |
| O55 | 10-18 | 我试用一下 → 看聊天记录接着修 | 仓库主人 | 已完成 | 6 个问题修了 5 个（PR #14）；“一句话既改条件又提问”“紧凑要几天”还不行；10-18 调度员改造后，一句话里又改又问能按顺序都做（conversation-v1 C04、C14，v2 V05、V13）；“紧凑要几天”资料里本来就没有，不编 | 第 6 个问题转成 O56 |
| O56 | 10-18 | 住处加营业季节，关门的住处不要排 | 仓库主人（任务卡片） | 已完成 | PR #15（56 家季节性住处，`src/data/lodging-seasons.ts`） | |
| O57 | 10-18 | 先把对话修好再做别的；第三批把真实多轮对话写成评测（先写期望再跑） | 仓库主人同意的计划 | 已完成 | 两次试用的对话写成了 pytest；正式的多轮对话评测集没写；10-18 写了 conversation-v1（20 组 52 轮）和没见过的 conversation-v2（15 组 34 轮），先提交期望再跑，两组都当 CI 门禁 | |
| O58 | 10-18 | Qwen3.5 4B 只是在识别问题吗？感觉很不智能 | 仓库主人 | 已完成 | 助手建议让模型做“调度员”（工具调用），等仓库主人决定；10-18 做了：调度员（`dispatcher.py`、`prompts/dispatch_v1.txt`），多轮对话评测从 12/20 到 20/20，没见过的第一次跑 14/15（关掉调度员是 6/15） | 对应 P14 多智能体 |
| O59 | 10-18 | 列表说明项目进度、离最终目标和我的要求还差什么；之前的要求都完成了吗；核对表要存起来，当目标努力完成 | 仓库主人 | 已完成 | 本文件 | |
| O60 | 10-18 | 读 NPS 实时公告、模型提取关闭信息（助手提议，仓库主人同意排进计划） | 计划 | 已完成 | PROJECT.md 下一步第 2 条；10-19 第一部分做了：模型读公告提取关闭、代码核对，151 条快照和标准答案，比规则好（类型 58% → 76%，日期 0 → 16/24），还没接进排行程；10-19 第二部分：Copilot 排行程用上提取出的关闭（两周内出发），每晚自动抓公告、新的关闭开 issue；模型提取还要在本机跑，网站行程页还是用关键词规则，`closures.ts` 还是手动的；10-20 补上闭环：每晚抽查模型分数、提议改 `closures.ts`（bot 分支，人开 PR 合并）、网站行程页用上模型提取的结果；仓库主人定“模型提议、人来批”，`closures.ts` 保留为人工核对的数据和标准答案 | 对应 P8、P36 |
| O62 | 10-19 | “奥林匹亚”是打错字，不要当别名加；可能打错字时做相似判断、反问一句 | 仓库主人 | 已完成 | PR #19：`catalog.similar`、`confirm_park`；一句话里认不出的公园名不再悄悄丢掉 | |
| O63 | 10-19 | 加一个“国家公园可能遇到的危险”模块：棕熊、野牛、美洲狮等野生动物伤人事件，以及别的常见危险（落石、山洪、高温、溺水……）和怎么防 | Tianyue Chen（JadenChen10）提议，仓库主人转述 | 已完成 | 11-22：公园页新加“安全”（`/parks/<公园>/safety`），全站 `/safety`；15 种危险（熊、野牛、驼鹿和马鹿、美洲狮、毒蛇、短吻鳄、坠落、溺水和冷水、山洪、高温、地热、雷电、高原反应、失温、开车），每种写实际多常见、怎么防、遇到了怎么办、官方资料提到的公园，近几年官方通报的事件 8 条；NPS 死亡记录的统计（2014–2019，车祸、溺水、坠落最多，野生动物 6 年 3 起）；同行适合度里标了危险的景点按危险列出；70 座公园都附官方安全页面；中英文 | 只用官方资料（NPS、Parks Canada、NWS、CDC），转述加链接；只有新闻的事件标出来，没有官方说法的不放；SAFETY_CHECKED 以后要复查 |
| O64 | 10-21 | 刷到小红书帖子，想照着它的路线去玩：网站要能读出帖子的路线、排成行程。复制文字太麻烦，很多帖子正文不写行程、路线只在图上 | 仓库主人的朋友提议，仓库主人要求记成目标 | 没做 | 打算的做法（10-21 和仓库主人商量的）：用户把帖子的图存到相册，在行程页的 Copilot 一次上传几张（电脑上可以粘贴、拖进来；安卓装到主屏后可以从“分享到”直接发过来，iPhone 的 Safari 不支持）；能看图的模型（Gemini，本机小模型看不了图；本机识别文字只当备用）读出第几天去哪、从哪出发，对到网站的景点，先给用户确认、对不上的列出来，再交给排行程引擎，按日期照常检查封路、抽签、住处、同行适合度。只给用户自己排这一趟，不存帖子内容、不做公开的路线库；不按链接自动打开小红书（要登录、有防机器人验证，WR2、R3 不变）。要新加“导入路线”的动作和帖子式的评测样例（截图只放本机、不提交）；用户是安卓还是 iPhone、测试用的帖子还没给 | 先记下 |
| O65 | 10-21 | 排行程时间长的话，做个界面让用户过渡，别干等 | 仓库主人 | 已完成 | 现在对话框等回复时只有一行闪烁的“思考中”，一轮最长等过一分多钟（10-21 试用：第一句 71 秒、排行程那轮 49 秒，PR #47 已经压短）。打算：Copilot 每走一步就报一次（理解需求 → 读 NPS 公告 → 排每天的路线 → 写说明），对话框按真实的步骤显示进度和已经等了多久，不按时间假装走进度；认出公园、日期、天数后马上显示出来，等的时候可以放这几座公园的照片和一句介绍。要把现在“一问一答”的接口改成边做边报（流式返回或者分段查询），网站这边跟着改；不改排行程本身的结果 | 10-22 做了：Copilot 每做一步报一次（`messages?stream=1`），对话框里是一张公路旅行的小画，车沿着公路开就是进度条，太阳跟着升起来，开到帐篷就是排好了；不把步骤念出来，先显示认出的条件 |
| O66 | 10-21 | 做完一个大功能就发一个新版本，别攒太久 | 仓库主人 | 已执行 | GUIDE.md“发一个新版本”写了什么时候发、版本号怎么升，每一版的说明写在 `docs/releases/`；v0.3.0（10-21）是第一次按这个规矩发的 | |
| O67 | 10-22 | 一趟可能很长、去很多座国家公园（仓库主人走过：死亡谷 + 红杉 + 国王峡谷；锡安 + 布莱斯 + 佩吉的羚羊谷、马蹄湾 + 大峡谷），要考虑这种情况；说“我还要去红木”是加一座，不是换掉 | 仓库主人 | 已完成 | 10-22：一趟最多 6 座（原来 4 座），不再要求都挨着第一座，一段一段连得起来就行（常一起玩的，或者开车 7 小时以内，`src/lib/trip-parks.ts`）；6 座以内各种先后顺序都试一遍。行程页的“顺路一起玩”和 Copilot 都按这个。Copilot：“还要去 / 也去 / 再加 / 顺便”是加公园；调度员把公园当景点加减的，改成加减公园；点了行程里没有的公园又不是在问的，按条件读；太远的说清楚没加 | |
| O68 | 10-22 | 公园概览要有地图，让用户知道公园在哪、有个概念；概览内容太少 | 仓库主人 | 已完成 | 10-22：概览加了“在哪里”（线描小地图：公园、常用机场和车程、开车一天能一起玩的公园）和“一年里什么时候去”（12 个月的气温、能去的景点、人多不多、雨雪、特别活动）；`park-locator.tsx`、`park-year.tsx` | |
| O69 | 10-22 | 景点页看列表时地图跟着鼠标拉近不合理，要不要改成点了名字才放大 | 仓库主人 | 已完成 | 10-22 助手的意见：往下翻列表时鼠标扫过一张张卡片，地图一下一下拉到几百米，看不到周围、会晕。改成停在卡片上只让地图上那个点亮起来、镜头不动；点名字才飞过去，拉近到比例尺约 1 公里（原来 300 米），行程页也一样 | |
| O70 | 10-22 | 做一个徒步路线专门页面，链接 AllTrails | 仓库主人 | 已完成 | 10-22：公园页加“徒步”（`parks/[code]/hikes`）：地图画出步道，每条写长度、爬升、时间、难度、开放月份、许可证、带孩子老人，按难度、长度筛；每座公园的 AllTrails 页逐个核对过，单条步道是只搜 AllTrails 的搜索链接（AllTrails 没有不登录能查的接口，不抓它的页面） | |
| O71 | 10-22 | 后台放一张模型调用的架构图；做一个英文版的后台，让老师查看 | 仓库主人 | 已完成 | 10-22：后台最上面是架构图（`architecture-diagram.tsx`：网站 → Next.js 中转 → Copilot 服务里的调度员、摘条件、plan_trip、Critic、Writer、查询工具、回答问题、收尾；聊天四步的模型顺序；每晚读公告那一路；日志、CI 回放门禁、MLflow）；`/en/admin` 是英文版。线上要等 Copilot 放到 Hugging Face Space、设好访问密码 | |
| O72 | 10-23 | 徒步是国家公园最重要的玩法（“去国家公园不徒步等于没去”）：行程引擎用上 AllTrails 的数据——挑步道参考 AllTrails 热度、拿 AllTrails 核对我们的步道数据、徒步页上任何一条 AllTrails 步道都能加进行程 | 仓库主人 | 已完成 | 10-23：① 徒步的热度改看 AllTrails 评价数的园内排名，不看 Google（仓库主人指出雾径这种人人都走的步道 Google 上只有几百条评价；先做的“只给没有 Google 名次的补空缺”没解决这个问题，当天改掉）；② `npm run check:hikes`：415 条对上的里 65 条相差大，11 条多半对错了路线（报告在 archive/audit/2026-10-23/），引擎不用这 11 条的 AllTrails 热度；我们自己写错的那部分要逐条按官方资料核对，还没做；③ 徒步页 2,000 条热门步道都能加进行程（网站没收录的约 1,630 条按估算的时间和借用的车程排）；Copilot 还不能按名字加这些步道 | |
| O73 | 10-26 | 给一个本机自己能直接运行的入口 | 仓库主人 | 已完成 | 10-26：根目录双击 `start.cmd` 开 Copilot 和网站、打开行程页，`stop.cmd` 关掉；`-LocalModel` 只用本机模型（GUIDE 第 4 节） | |
| O74 | 10-26 | Tesla 的充电桩专门做一个页面，要有地图；有什么充电桩参考多方面的消息 | 仓库主人 | 已完成 | 10-26：每座公园页加“Tesla 充电”：超充和目的地充电，NLR 和 OpenStreetMap 两份资料合并对照（只有一边有、桩数不一样的标出来），超充按从定位点开过去的时间排，每家推荐住宿到最近的超充多久；Tesla 官网地图拦自动访问、supercharge.info 没写数据授权，只放链接（DEVELOPMENT.md 代码结构） | |
| O75 | 10-27 | 有人问“怎么确保排出来的行程是对的、真实存在”：A 数据保质期检查（超过半年没核对的到期提醒）、B 每一站显示资料出处、C 拿真实行程做评测，三个都做 | 仓库主人 | 已完成 | 10-27：见 TRUST.md。A `npm run check:freshness` + 每月一次的 GitHub 定时任务；B 行程里每一站的“资料出处”；C `npm run eval:routes`，73 条博主和 NPS 官方行程，有名景点覆盖 86%，节奏和 NPS 官方推荐几乎一样，`npm test` 里有门禁 | |
| O76 | 10-28 | 加一档更慢的节奏（评测显示博主比“轻松”还慢） | 仓库主人 | 已完成 | 10-28：“悠闲”：一天最多四站、出门七小时左右、不排困难徒步；对照真实行程博主 3.3 站 / 悠闲 3.5 站。网站的向导四档，Copilot 认“越轻松越好”“一天就去一两个地方”，追问的选项里是第 4 个“更悠闲”（前三个的序号不变） | |
| O77 | 10-28 | 动画太卡、进度条也卡，全面优化动画部分 | 仓库主人 | 已完成 | 10-28：路线动画每帧不再重新切图（整条路线放一次、只换渐变）、车头改成 DOM 标记、进度条只改 transform、开始前预热显卡程序、播放时停掉每 30 秒的时钟、数据没变不重新交给地图；Copilot 等回复的进度条改成每帧按路的曲线走；开场动画的中线改成 scale。`npm run perf:tour` 测得的前后对比见 timeline 2026-10-28 | |
| O78 | 10-28 | 找成熟的 skill 或能参考的项目；照 TravelPlanner、TripCraft 的方法给行程打分 | 仓库主人 | 已完成 | 10-28：skills 市场上的旅行规划 skill 都只是提示词、装的人少，不装；照两篇论文做了 `npm run eval:quality`（110 条请求，最终通过率 95.5%，时间 0.742、空间 0.998、顺序 0.972），`tests/plan-quality.test.ts` 当门禁，见 TRUST.md | |
| O79 | 10-28 | 拿 VROOM 当裁判看分天 | 仓库主人 | 已完成 | 10-28：`npm run eval:referee`（pyvroom）：103 条两天以上的行程，最累的一天不许变长时 VROOM 不比引擎省车（28,336 / 28,189 分钟），只有 4 条能少开 30 分钟以上（大沼泽地 151 分钟） | |
| O80 | 10-28 | 徒步页加海拔剖面和 GPX 导出 | 仓库主人 | 已完成 | 10-28：364 条步道的海拔剖面（`npm run data:elevation`，和 AllTrails 比中位数 1.01 倍），鼠标在剖面上移动、地图上跟着走；下载 GPX（路线 + 海拔）。顺带查出 5 条步道资料里的爬升多半写错了（archive/audit/2026-10-28/elevation-check.md） | |
| O81 | 10-28 | 评测查出的问题：引擎和数据要修的 | 评测 | 已完成 | 10-28 修了引擎的（`tests/plan-fixes.test.ts`）：奇里卡瓦点名要去的看星空排进去了（看星空那天晚回 90 分钟以内不算太晚）；Kettle Falls 游船赶得上（生成时按当天去的公园的时区算）；换公园那天、一整天的巴士和小飞机那天不再太满（最后再查一遍，先对调再去掉分数最低的）；大沼泽地三天少开 236 分钟（景点挪到同一座公园的别的天）；大棱镜温泉观景台改到下午。行程质量最终通过率 95.5% → 100%、时间分 0.742 → 0.770。5 条步道的爬升按 NPS 官网重查（archive/audit/2026-10-28/elevation-recheck.md）：NPS 写的是 Elevation Change（最高点和最低点的高差），资料照抄进了“累计爬升”，魔鬼花园、双 O 拱门、切斯勒公园、Balconies 四条改成高程剖面（魔鬼花园按 AllTrails）的累计爬升；Tanque Verde 是景点的点放远了 0.7 英里，挪回 NPS 说的 0.6 英里处、重画路线。10-28 还剩 VROOM 能少开 50 分钟以上的 4 条。11-22 重跑 VROOM 裁判：布莱斯 + 锡安、大峡谷 + 锡安已经被后来的改动修掉；引擎再改两处：没排景点、要换住处的一天把换住处的车程算进总车程（原来算 0，所以不敢把只剩一个景点的那天挪空），挪景点时也试一整天的几个景点一起挪、住处不变只重排这两天；110 条请求里 5 条少开车（落基山 −173 分钟、甘尼森黑峡谷 −58、冰川湾 −48、圆顶礁 −20、比斯坎 + 大沼泽地 −10），没有一条变差，行程质量评测照旧 100% | 还剩两条 VROOM 说能少开 50 分钟以上的，查过不是引擎的错：雷尼尔山按网站的车程只能再省 13 分钟（VROOM 的车程表更粗），瓜达卢佩山要把“悠闲”那天排到 5 小时以上（VROOM 只看 7 小时的上限） |
| O82 | 10-28 | 步道全面采用 AllTrails 的数据，不需要依靠 Google Maps | 仓库主人 | 已完成 | 10-28：徒步（356 个）不再挂 Google 的评分、评论数和名次，卡片、行程、排序、自动生成攻略、Copilot 查景点都只看 AllTrails；对错路线的 9 条和没对上的 8 条不显示评分，徒步页按我们自己的距离、爬升列出（Tanque Verde 不再显示别的路线的 8.5 公里），见 [timeline/2026-10-28-trails-alltrails-only.md](timeline/2026-10-28-trails-alltrails-only.md) | Copilot 多轮对话的三组回放要用本机模型重新录 |
| O83 | 10-28 | 路线动画地图加载太慢：车开过去了地图还没出来；太远的行程别放大太多 | 仓库主人 | 已完成 | 10-28：每天开始前沿路线提前下载瓦片（浏览器缓存，第二次请求 3–8 毫秒）、长途时镜头拉远（9.6–12.4 级）、讲解版的 3D 地形用 512 像素的地形源（地形瓦片少四分之三）、镜头压低时远处少下载、底图跟不上时车慢下来等（每段最多 4 秒），控制条上写“地图加载中” | |
| O84 | 10-28 | 进度条要像 YouTube 那样跟着播放走、能拖动 | 仓库主人 | 已完成 | 10-28：动画改成一个钟说了算（进度条只看钟，画面按钟摆出来），讲解词按句排在时间线上；拖动时画面跟着走，松手从那一句接着念；J / L 跳 10 秒；朗读快慢边念边量、按实际重排；浏览器说了念却没开口时只出字幕。现成的方案（HyperFrames、Remotion）是同样的思路，但它们是做视频文件的，不能直接驱动实时地图，所以自己做 | |
| O85 | 10-28 | 动画旁边放天气；行程里给穿衣建议、要不要带伞 | 仓库主人 | 已完成 | 10-28：每天卡片的天气下面写“穿衣 · 雨具”（预报或往年同期，看这天有没有徒步、要不要赶日出、晚上在不在外面）；路线动画旁边放这一天的天气、穿衣和雨具，讲解版每天开头念出来 | |
| O86 | 10-28 | 试一下 DeepSeek 的 API | 仓库主人 | 已完成 | 10-28：`DeepSeekProvider`（`COPILOT_PROVIDER=deepseek`，默认 `deepseek-flash`），全套六组评测 268 次 $0.08：单句不如 Gemini（没见过的 34/40 对 39/40），多轮、真实对话差不多（v3 15/15）。仓库主人定了放在免费模型后面当付费备用（见 O89；RESULTS.md 第五轮） | |
| O87 | 10-28 | 后台计费，针对所有模型（免费档的 API 看不到用了多少） | 仓库主人 | 已完成 | 10-28：计费总账 `nps_copilot/ledger.py`，每次真的调用模型都记（聊天、每晚读公告、评测、裁判），后台“计费（所有模型）”：实际花费、按付费标价折算、今天的免费额度；每晚 GitHub 上读公告的那一份发布到 data/alerts-live 分支的 usage.json 一起算 | |
| O88 | 10-28 | MiniMax 不再免费：从 OpenRouter 找免费可用的模型 | 仓库主人 | 已完成 | 10-28：OpenRouter 模型列表里 19 个免费的，试了 Nemotron 3.5 Super（各地写法 16/17）和 dots-3（13/17），换成 Nemotron；读公告改成 Gemini 排第一 | |
| O89 | 10-28 | 把 DeepSeek 放在免费模型后面当备用 | 仓库主人 | 已完成 | 10-28：聊天、读公告两条链都是 Gemini → Nemotron → Qwen3.8（免费）→ DeepSeek Flash（付费）→ 本机；`test_paid_deepseek_only_answers_after_every_free_model_fails` 检查免费的能答就不碰付费的。线上（HF Space、GitHub 每晚读公告）要另加 `DEEPSEEK_API_KEY` 这个 secret 才会用 | |
| O90 | 10-28 | 多写一些测试，现在测试案例过少，不够扎实、靠谱 | 仓库主人 | 已完成 | 10-28：新的没见过的评测样例 held-out v2 70 组（约四成故意刁难），先提交期望再跑：第一次 61/70，改了规则以后 70/70，当第八组门禁；规则那一层的逐条测试 216 个（`tests/test_rules.py`），Copilot 的 pytest 从 223 个到 439 个。测试找出并修了 10 处读错的地方（18 个机场没英文名、过去的日期照排、“不错/nice”当成否定……，见 RESULTS.md） | |
| O91 | 10-29 | 计费的花费不要写零，按预估去算；DeepSeek 的价格按它后台扣的对上 | 仓库主人 | 已完成 | 10-29：花费都按 `monitor.estimate_cost` 估：免费档按付费档的标价、本机按电费、没有付费版的按同类模型；DeepSeek 改成按人民币、北京时间分时段、缓存命中另算，10-28 的 268 次算出 ¥0.1325，和 DeepSeek 后台的 ¥0.13 对上（原来按高峰、不算缓存，多算了 4 倍多） | |
| O92 | 10-29 | 线上也显示计费等事情，不需要隐藏，保持线下和线上一致 | 仓库主人 | 已完成 | 10-29：后台接口没设访问密码时不再返回 404，线上和本机给的一样；本机的计费总账推到 `data/alerts-live` 的 `usage-local.json`（`publish.py`，start.cmd 开的服务每小时一次），线上的后台和每晚的加起来看 | |
| O93 | 11-13 | 先做 search agent（fine-tune 往后放）；问为什么不能直接接谷歌搜索的结果做 RAG | 仓库主人 | 部分完成 | 11-13：助手建议先只用站内工具做（谷歌的 Custom Search 不收新用户、2027 年关掉；Gemini 自带的谷歌搜索免费档用不了；网页信息不一定对、可能藏注入、没法稳定评测），联网搜索做成最后一个工具、只搜官网，Tavily 每月 1000 次免费最合适；第 1 步评测题 `copilot/eval/cases/agent-v1.jsonl` 写好、冻结 | 11-20 随 copilot-v0.6.0 发布（只用站内 9 种工具，评测自己查 39/44），Modal 上加 `COPILOT_QA_AGENT=1` 才打开；联网搜官网（Tavily）还没做，等评测里答不了的多了再说 |
| O94 | 11-22 | 修 30 道软要求题里没做到的（前两天大提顿后四天黄石、一天只去一个片区） | 仓库主人 | 已完成 | 11-22：天数按原话认、一天一个片区先挑片区再整片分天、园里的地方不当成公园；soft-v1 多 agent 4B 27、35B 29、gpt-oss 27、Gemini 28（看过失败再修的）。“两晚都看日落”本来做不到，照实说 | |
| O95 | 11-22 | 考题补上“什么要求都没有”的对照题，一半中文一半英文 | 仓库主人 | 已完成 | 11-22：`soft-v2.jsonl` 20 道（10 中 10 英），先提交再跑；本机三个模型和 Gemini 调度员、多 agent 都 20/20，没有无中生有（4B 编的 20 条、35B 的 3 条被代码拦下） | |
| O96 | 11-22 | 更新后台的技术栈和内容；测试写进后台，单独一页看几轮测试的结果和对比 | 仓库主人 | 已完成 | 11-22：后台加“技术栈”、架构图“多 agent 排行程”；`/admin/evals`：测试分几层、多 agent 对照调度员、本机模型对照、门禁、历次评测 34 轮（`src/data/eval-history.ts`） | |
| O97 | 11-22 | 线上发版 | 仓库主人 | 已完成 | `copilot-v0.7.0` 至 `copilot-v0.7.4` 均已打 tag 发版并部署 Modal 正式环境 | |
| O98 | 11-24 | CI 门禁回放的是本机 4B 的录音、线上是 Gemini：不用每周跑，一次性补上、演示前再跑一次 | 仓库主人 | 已完成 | 11-24：`live-v1` 20 段真实说法的对话（中英各半），先提交再用 Gemini 跑：第一次 19/20，修了“换公园被当成重新开始”以后 20/20；录音当第 11 道门槛。12 月 3 日前后再真跑一次（11-25 仓库主人改的，到时候先问） | |
| O99 | 11-27 | Copilot 的对话界面照 ChatGPT 规划行程时的交互优化 | 仓库主人 | 已完成 | 11-27：一开始说话就变成对话（细标题、“新对话”、能滚动的一栏、输入框在下面）；回复按块排版，每天画成一条路线（出发、各站时间、住哪）；新回复一块一块出来；等回复时写真实的这一步和秒数；“这一步做了什么”收成一行角色名、点开看细节；追问选项放进回复里带编号；复制、停止、回到最新、出错再试一次、排好后的几句建议。见时间线 2026-11-27-copilot-chat-ui | |
| O100 | 12-01 | 行程页照首页的风格改版，做到 awwwards 获奖作品的水准、完全流畅 | 仓库主人 | 进行中 | 12-01：整页换成首页的深藏青；排好行程后先看封面（公园大照片、大标题、数字）和每天的照片卡，每天开头一条照片横幅；地图换深色底图，读到第几天地图就飞到第几天（滚动叙事）；表单挪到最后。12-02（第二批）：每天的时间线改成一条这天颜色的竖线串起带编号的站点、每站一张小照片、大号的时间；每天开头一排数字（活动、开车、日出、日落）；补给、机票、预算改成卡片和大号数字，预算加了一条比例条；Copilot 对话框不再关在小框里滚、每天的回复变成一排卡片（点了跳到那天）、输入框换成深色，往下翻到行程里底部一直有一条能接着说的输入条。12-02（第三批）：地图重新配色（深藏青的底、深蓝的水、压暗的道路，冷色的淡地形阴影，路线压在所有底图线条上面、加深色描边，控件换成深色）；空行程的页面改成按步骤编号的表单加热门景点的照片卡；用本机 Chrome 在 4 倍慢的 CPU 上量滚动、按量出来的修了几处卡顿（悬停让整页重画、页头和区块导航每次滚动都查位置、毛玻璃、地图加载）。还没做：真机（手机）上用一次确认。见时间线 2026-12-01-plan-page-dark、2026-12-02-plan-timeline-chat、2026-12-02-map-empty-smooth | |
| O101 | 12-04 | 做一个用户反馈的地方，形成数据飞轮（第一步：点踩和原因、看出来的信号、后台的反馈列表、复制成评测题草稿） | 仓库主人 | 已完成（核心闭环） | 12-04：第一步已随 `copilot-v0.7.4`（#148）发版上线；同日补上 `feedback.promote()`（CLI `python -m nps_copilot feedback --promote`）、基于近期真实试跑问题的回归集 `copilot/eval/cases/feedback-v1.jsonl` 及 `tests/test_feedback.py` CI 端到端门禁 | 可选后续：每天卡片上的“这天排得不好”、用真实模型给 `feedback-v1` 录音加回放门禁 |
| O102 | 12-07 | 上学校集群训练本地模型，用一用学校的资源 | 仓库主人 | 已完成 | 12-08 开通 Explorer、核对账户和目录；12-09 Qwen3.5 4B 整条路跑通（容器、A100 上 LoRA 训练、合并、转 GGUF、压成 Q4_K_M、放回本机 Ollama、六套评测）：第二版数据六套都不比原版差、单句快一倍多，第一版背了模板（单句少对 16 题）。教程 `copilot/train/README.md`，成绩 RESULTS.md 12-09 | 35B、Qwen4 见 O103 |
| O103 | 12-09 | 本地的三种模型（Qwen3.5 4B、Qwen3.5 35B-A3B、Qwen4 35B-A3B）都训一下试试，一个一个来、不同时训 | 仓库主人 | 已完成 | 12-09：4B 做完（O102）；35B 做完：H200 上训 14 分钟，在 courses-gpu 的大内存机器上合并，六套都不比原版差，compare-v1 26 → 28 组、hard-v3 37 → 38 轮，单句约 3.4 → 2.4 秒（RESULTS.md 12-09）；Qwen4 35B-A3B 用第二版数据在 H200 上训完（56 分钟，验证 loss 0.0022），不压缩、在集群上用 Transformers 评测：单句四套 147/152 → 150/152、没有变差的，CPU 预检回放 Jun 的录音分数一模一样，见 RESULTS.md 12-09 和时间线 2026-12-09-qwen4-finetune | 12-09 仓库主人定三个模型都算做完；三个模型的对比在后台 `/admin/evals` 的“在学校集群上微调本机模型”。没做的：Qwen4 的 hard-v3、compare-v1（卡在 cuDNN 注意力）、本机 Q4 + Ollama 版本的评测；本机兜底照旧用原版 Qwen3.5 35B-A3B |
| O61 | 10-18 | 网站行程页加对话框（助手提议，仓库主人同意排进计划） | 计划 | 已完成 | 10-19：行程页的对话框（`copilot-chat.tsx`，经 `/api/copilot/chat` 连本机 Copilot），排出的行程原样放进行程页，可以接着改；没开 Copilot 时不显示。演示时 Copilot 放哪（本机还是服务器）还没定，先按本机 | 对应 P22 |

### D. 长期规则

| # | 日期 | 规则 | 来源 | 状态 | 证据 / 缺什么 | 备注 |
|---|---|---|---|---|---|---|
| R1 | 10-16 | 所有 commit、PR 标题和描述中英双语 | 仓库主人 | 已完成 | 见 O19 | |
| R2 | 10-16 | 不把 key、密码写进仓库或替用户填；`.env.local` 不提交 | 仓库主人给 key 时定下 + 安全规则 | 已完成 | git 历史没有 key；`.env.local` 没被跟踪；PROJECT.md、GUIDE.md 写了 | |
| R3 | 10-16 | 不登录任何网站；不爬小红书；博主、明星内容只转述加链接 | 项目约定 | 已完成 | GUIDE.md“约定”、DEVELOPMENT.md | 这也是明星同款没到数量的原因之一 |
| R4 | 10-15 | 推送、打 tag、发版、改仓库设置、删除东西前先问仓库主人 | 项目约定 | 已完成 | GUIDE.md 第 8 节；转录里每次都先问了 | PR #10（只改版本号）是助手在仓库主人同意发版后自己合并的 |
| R5 | 10-17 | 解释 DevOps / LLMOps 当初学者讲、多打比方，用中文 | 仓库主人 | 已完成 | 自动记忆 `explain-like-beginner.md`；PROJECT.md“课程和团队” | |
| R6 | 10-16 | 事实以英文官方资料为准，中英文一起改，记来源 | 仓库主人 | 已完成 | GUIDE.md“约定”、`scripts/rekey-zh.py` | |
| R7 | 10-16 | 搜索额度快用完时先写交接 | 仓库主人 | 已完成 | GUIDE.md 第 8 节、自动记忆 | 同 O27 |
| R8 | 10-17 | 一件事只写在一个文档里；改了东西在 PROJECT.md 记一笔 | 仓库主人提出文档太散后定的 | 已完成 | 规则写在 GUIDE.md；PROJECT.md 有几处没跟上（见 O20 备注）；10-18 更新了过时的几处，重复的阶段表并成一张 |
| R9 | 10-17 | 评测新样例先写期望再跑；看过失败的那批改当回归门禁 | 项目约定 | 已完成 | `holdout-v1.manifest.json`、`regional-v1` 先提交期望；RESULTS.md | |
| R10 | 10-16 | 默认只用本机模型，不自动退到云端 | 仓库主人对另一个助手说的（archive/LLMOPS_WORK_LOG.md） | 已完成 | `CloudProvider` 默认关 | 和计划书 P11 冲突 |
| R11 | 10-15 | 每个功能开分支、走 PR 合并 | 项目约定 | 已完成 | 15 个 PR；分支保护 | 原计划“队友 review 后合并”，实际都是仓库主人自己合并（不需要批准） |
