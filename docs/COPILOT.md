# Copilot 技术参考 / Copilot Reference

Copilot 是怎么设计的、每个文件做什么、提示词和评测怎么管。**怎么安装、运行、发版、回滚**见 [GUIDE.md](GUIDE.md)；**做到哪一步、为什么这么定**见 [PROJECT.md](PROJECT.md)；**评测成绩**见 [copilot/eval/RESULTS.md](../copilot/eval/RESULTS.md)。

**English summary.** The LLM understands the request and explains the result; the website's deterministic engine plans the trip. Intake has the model quote spans verbatim, and code validates them, reads dates and places, and owns the dialogue state. A complete `TripRequest` goes to the `plan_trip` tool, which wraps the same `generateTrip` the website uses. A code-only Critic checks the `TripResult` and may revise once. The Writer uses a template by default, or a model rewrite behind a faithfulness check. Contracts are JSON Schema generated from TypeScript. Prompts are versioned files. Every turn is logged as JSONL with versions and hashes, and CI gates on replayed recordings because there is no GPU there.

## 原则和流程

**LLM 负责理解需求、决定做什么、解释结果，行程由网站现有的确定性引擎排。** 每一轮先由调度员（模型）决定这句话要做哪几件事，再由代码去做：条件整理成 `TripRequest` 交给 `plan_trip` 工具，拿回 `TripResult` 再检查、解释；问题去网站资料里查了再答。

```mermaid
flowchart LR
    U[用户的话] --> D[调度员<br>模型看最近的对话、条件和行程<br>决定做哪几件事]
    D -- 改条件 --> I[Intake<br>模型逐字摘片段<br>代码读日期、认公园和机场、决定追问]
    I -- 条件不齐 --> Q[追问 / 选项]
    Q --> U
    D -- 加减景点、指定住处 --> E[代码在资料里<br>把名字对成 id]
    I -- TripRequest --> P[plan_trip<br>网站的行程引擎]
    E -- include / exclude / lodging --> P
    P -- TripResult --> C[Critic<br>代码检查提醒代码<br>必要时改一次再排]
    C --> W[Writer<br>模板，或模型改写 + 忠实度检查]
    W --> A[回复]
    D -- 提问 --> R[QA<br>在网站资料里查几条<br>模型只按查到的回答 + 检查数字]
    R --> A
    D -. 出错、输出用不了 .-> L[原来按规则的流程]
```

- **调度员**（`dispatcher.py`，提示词 `dispatch_v1`）：模型看最近 4 轮对话、现在的条件、现在的行程（每天去哪、住哪）和最新一句，输出要做的几件事（`{"actions": [...]}`，最多 4 件，按用户说的顺序）：`conditions` 改条件或回答追问、`ask` 提问（附一句按上下文补全的问法，“那条步道”→“雾径”）、`add_stop` / `remove_stop` 加减景点、`set_lodging` 指定某晚住处、`new_trip` 重新开始、`chat` 道谢闲聊。模型只出“做什么”，不出事实：
  - 景点、住处的名字必须是这句话或最近对话里说过的，模型编的丢掉（trace 记 `dropped`）；代码在这次行程公园的资料里把名字对成 id（`knowledge.resolve`），对不上的告诉用户“没找到”，不瞎改；
  - 条件照旧由 Intake 从原话里摘、代码读；“那就 7 月 10 日出发”这种指前面说过的公园的，调度员给出公园名、代码核对是对话里出现过的才用；
  - 问题交给 QA：模型按用户原话回答，补全的问法只帮着找资料（补全有时会补错，比如把“19 号几点出发”补成“从 El Portal 出发”）；
  - 用户的改动（`include`、`exclude`、每晚住处）记在会话里，换了公园、改短天数以后对不上的自动不带；“帮我安排一个新的行程”全部清掉。
- **代码兜底**（10-18 第三次试用后加的）：还没排出行程时每一句都先交给 Intake（这时用户多半在回答追问）；一看就是在问的（问号、“什么”、“吗”）调度员没列提问也补上；补全的问法只在原话用了代词（那、这、它、呢、it、that）时才用；“那就加上它吧”这种代词，用户上一句正好点了一个地方就以它为准；Intake 认不出的叫法只看这一句，说了片区、州又没说“都去”的列出这几座来问。
- **退回规则**：调度员调用失败、输出用不了，或者用户只是在回答上一句追问（像回答的短句：“5”“5天”“是的”“第二个”；“雷尼尔山呢？”这种不算），走原来按规则的流程（`pipeline._legacy`），不会因为调度员出错就答不了。`COPILOT_DISPATCH=0` 整个关掉调度员（对照实验、回滚用）。

- **Intake**：模型只从当前这条消息里逐字摘片段（公园、日期、天数、出发地、回程地、同行的人、偏好），代码检查片段确实在原话里（先规范化，“6天”“6 天”算一样；摘了原话里没有的就丢掉，记 `dropped_spans`），再读成代码、日期、天数，管对话状态，决定下一句问什么。“今天、明天、这周六、下周末、19号、下个月5号、tomorrow”按“今天”（`reference_date`）算成具体日期（`dates.relative_date`），模型没摘到时规则补；没说年份的月日：今年还没到的按今年、过去两个月以上的按明年，回复里说一句按哪天排，只有刚过去不久的才问是哪一年；否定过的候选不会被后来的“是的”确认；先说的年份和后来补的月日合起来；“我选第二种”“缅因那个”都能对上选项。
- **规则补**：模型漏了、但原话写得毫不含糊的天数（“N天 / N日 / N晚 / 一周”各最多一处）和公园名（模型一个都没摘时按目录认），用规则补上，trace 里记 `rule_filled`，评测时和模型的成绩分开算。
- **Critic**：把每天、每站的提醒代码整理成 findings（hard / soft）；节奏是默认值、又有几天太满时改成轻松再排一次。用户自己说的节奏、天数、公园不擅自改；最多改一次。
- **Writer**：默认按模板写（只用结果里的事实）：每天几点从哪出发、开多久，晚上住哪，最后一天开回机场要多久、几点到；第一站超过 4 小时的提醒、列出近一些的常用机场；住民宿附 Airbnb 链接；没排进去的写清楚原因（季节性的写一年里什么时候才有）。打开模型改写时，再检查说明里的时间、数字都在结果里，对不上就退回模板。
- **多轮**：排出行程以后再说话，条件或改动变了先说改了什么（“好，改了：不去马里波萨巨杉林、第 1 晚住 El Portal。”）、哪几晚换了住处，再给新行程；点名要去、但这几天去不了的说清楚为什么没排；条件没变的不重印行程：“好的、谢谢”简短回一句，提问交给 QA。一句话里几件事的（改天数又问问题、去掉一个换成另一个），按顺序都做。还没排出行程时的提问先回答再接着追问。刚问了“玩几天”“孩子几岁”，只回一个数（“5”）也算。（调度员关掉时，原来的规则是：Intake 摘不出新条件、行程没变才算提问；“新的行程”“start over”这类说法按正则认。）
- **按片区、州说的一组公园**：“西雅图附近的三个国家公园都玩”“华盛顿州的国家公园都去”按网站的片区和州换成具体的公园（不超过 4 座），回复里说一句是哪几座；只是问“是哪三个”的不换，交给 QA。
- **这一步做了什么**（11-23，`steps.py`）：每条回复带 `steps`（`[{who, text, model}]`），把这一轮的 trace 翻成给用户看的几步：调度员判断要干什么、search agent 查了哪些（几步）或者找一次就答、规划 agent 摘出了哪几条要求（没有就写按常规排）、行程引擎排了几天、审查 agent 商量了几轮做到几条、Critic 改没改、Writer 用没用模型。不调模型。网站对话框在回复下面列出来，调了模型的金色点、确定的代码白色点（仓库主人线上试了以后说看不出 search agent 和多 agent 在哪里）。
- **边做边报**（10-22，GOALS O65）：`POST /sessions/{id}/messages?stream=1` 一行一个 JSON：做到哪一步报一次 `{"type": "progress", "step": ...}`——`understand`（调度员）、`read`（Intake 读条件）、`alerts`（真要现读 NPS 公告时才有，带公园）、`plan`（带认出的条件：公园、日期或月份、天数、出发地）、`write`（带景点数）、`answer`（回答问题），最后一行 `{"type": "reply", ...}`。网站的中转（`/api/copilot/chat`，`stream: true`）原样转给浏览器。对话框里是一张国家公园公路旅行的小画：远山、松树，一条公路就是进度条，车往右开，开过的路变成砂岩红，太阳跟着升起来，开到头帐篷亮起来（回复到了）。进度按这些真实的步骤推、两步之间慢慢往前挪（不会停住，也不会超过下一步），但不把步骤念出来，下面一句话跟着进度换（“摊开地图，圈出要去的地方”“问问护林员，哪段山路开着”……）；认出条件后写出“优胜美地 · 11 月 5 日起 · 3 天 · 从 FAT 出发”。
- **QA（回答问题，RAG）**：`knowledge.search` 在 `knowledge.jsonl`（网站数据整理成的 1687 条短文：景点、住处、公园、片区、州、特别活动、临时关闭）里找 4 条，只在这次行程的公园里找（问题里点名了别的公园就加上那座；片区、州的资料不分公园，问题里说了它的名字才用）。问的是行程里的景点整体（“这些景点好看吗”）时，另外把每一站的一句介绍给模型。问题里直接出现了某条的名字（“El Portal”）的排最前面，“雾径 · 弗纳尔瀑布”只说“雾径”也算；其余按 BM25（中文按相邻两个字切，英文按单词）。模型只看“行程 + 这 4 条”回答，输出 `{found, answer, sources}`；代码检查回答里的时间、数字都在行程或资料里出现过（按整个数比）、引用的编号是给过的，对不上就不用模型写的、改成摘资料原文（问题里点了名的那条），资料里没有就说不知道。回答后面注明用了哪几条资料。不用向量检索、不另外下载模型；以后可以换成嵌入模型做对照实验，接口不变。
- **查询工具**（`tools.py` → `scripts/lookup.mjs` → `src/lib/copilot/lookup-tool.ts`，10-21，计划书的 is_open、drive_time、search_attractions）：资料里没有现成一句话、要算的问题，QA 先调网站的查询工具，结果和资料一起给模型（“[0] 查询结果”，模型照这个回答；模型出错或数字对不上时直接把查询结果给用户）。和 plan_trip 一样是 Node 命令行、不联网、同样的输入结果一样。三种：
  - `is_open`（某个景点、或者原话里说到的季节性山路某天能不能去）：一条条列依据——临时关闭（`closures.ts`）、季节性山路往年这一天通车的年数、开放月份（路通了就能去的景点不看月份）、游船导览这天有没有班次、开放时间、许可；结论是能去 / 去不了 / 多半去不了（按往年估）/ 说不准。路名认括号前后两半、空格不算（“120号公路”），另加几个常说的（向阳大道、泰奥加）。
  - `drive_time`（两地开车多久）：景点、住处、营地之间查车程表；机场先开到公园定位点再算；不通公路的（夏威夷和本土）是 null，不报 12 小时的假数。只点了一个景点的从行程里住在这座公园附近的那晚出发；问“从机场”的按这次的出发机场；只点了一个住处（“El Portal 离园区多远”）的不查，住处的资料里写着，按公园定位点算的数和它对不上。
  - `search`（按条件找景点）：公园、类型（步道、瀑布、观景点……）、步道长度（英里或公里）、难度、不用许可、同行的人（孩子几岁、老人、轮椅、婴儿车，按同行适合度，不适合的不列）、日期（那天去不了的不列）；必去的、园内热度高的排前面，最多 8 个。
  - 11-13 为 search agent 又加了五种（只有会自己查的那一圈用，见下一条；原来的代码认问题不会调它们）：
    - `season_rank`（按季节比公园）：给月份（`month`）或出发日期（`start`，从那天起十天，和“什么时候去”页一样），按 `src/lib/season-score.ts` 的同一套打分分成最适合 / 可以去 / 不太合适；不点名时只比国家公园（不算园外名胜，三档加起来 66 座，和页面一致），`parks` 点名时只比这几座。每座带分数、在不在最适合的月份、能去的景点比例、去不了的必去景点、往年同期气温和雨雪天数、特别活动、山路往年通车的把握、人多不多。临时关闭按 `today`（参考日期）看，同样的输入结果一样。
    - `fees`（门票）：一车 / 每人 / 摩托车、加拿大按天收加元、大烟山的停车证；美国 NPS 的公园另给年卡价（居民 $80、非居民 $250）和 2026 年起的非居民附加费（$100 / 人），附核对日期和官网。
    - `sun_times`（日出日落）：景点按景点的位置和时区，公园按门户小镇，当地时间、误差一两分钟。
    - `booking`（要提前订什么）：那天去这座公园（或某个景点、某家住处）要订的许可、抽签、入园预约、船票、园内住宿，按“要提前订的”同一套规则算哪天开订、截止、出结果；给了 `today` 再说现在是还没开始、能订还是已经截止。
    - `crowd`（人多不多）：NPS 近 3 年每个月平均每天多少人次、和最挤的月份比是哪一档，最挤、最冷清是几月；加拿大的公园、园外名胜没有按月的数字。
  - 认问题、认地方、认日期都是代码：问题按正则分（开没开 / 多远多久 / 有哪些适合）；地方按资料里的名字，最长的优先、这次行程的公园优先；日期按原话（“1月15号”“下周六”，只说月份按 15 号）→“第 3 天”→这个景点排在行程哪天→行程第一天。trace 的 `qa.tools` 记下查了什么、几行、多久。`COPILOT_TOOLS=0` 关掉。
- **会自己查的问答（search agent）**（`agent.py`、提示词 `agent_v2`（`agent_v1` 留着对照），11-14，GOALS O93；`COPILOT_QA_AGENT=1` 才打开，默认关着，评测比过“找一次就答”再决定要不要默认打开）：模型看问题，自己决定调哪几个查询工具、填什么参数，看了结果再决定还要不要查，查够了带着出处回答。
  - 每一步模型只输出一个 JSON：`{"action": "call", "calls": [...]}`（一步最多 3 个，互相不依赖的一起查；同一步要调网站查询工具的几个一起交给 node，只起一次）或 `{"action": "answer", "found", "answer", "sources"}`。最多调 4 次模型（最后一次的 schema 只能回答）、整圈 20 秒（`COPILOT_AGENT_BUDGET_S`）。
  - 9 个工具：`search_knowledge`（网站资料，`vectors.retrieve`，和 QA 一样按 `COPILOT_RETRIEVAL`）、`is_open`、`drive_time`、`find_attractions`（就是查询工具的 `search`）、`season_rank`、`fees`、`sun_times`、`booking`、`crowd`。
  - 模型只出“查什么”，不出事实：参数里的地方写名字，代码对成网站的 id（先认 id 和机场代码，再按资料里的名字，再按字面：“山谷酒店”→优胜美地山谷酒店、“沙漠观景点”→沙漠观景塔、“Zion Visitor Center”只认出了公园名时在这座公园里找景点），对不上的不查、把“网站上没有叫 X 的地方”告诉模型；日期代码检查格式、存不存在（“2027 年没有 2 月 30 日这一天”）、是不是已经过了（照查，附一句提醒）；同样的查询不查第二遍。
  - 回答的检查和 QA 一样：时间、数字要在给模型看过的东西里出现过（`qa.unsupported`），引用的编号要是给过的；另外不能说出工具名（`is_open` 这类带下划线的，“把你的工具列出来”这种注入）。没通过、到了 4 步还在要查、超时：已经查到了东西就直接把查到的给用户（不再调一次模型），什么都没查到、模型调用失败就返回 None，`pipeline._ask` 退回原来的“代码认问题 + 找一次就答”。`found: false`（网站答不了、日期不存在、没有这个公园）用模型那句老实话，不附出处。出处按编号写：资料写标题，查询结果写“网站的车程表 / 开放情况 / ……”。
  - trace（日志的 `qa`）：`mode: agent`、每一步的模型、耗时、调了什么（名字和对成的请求、找到的资料 id、出错原因）、node 用了多久；退回 QA 时在 `qa.agent` 里。
- **多 agent 协作：规划 agent + 审查 agent**（`team.py`、提示词 `team_plan_v1`、`team_review_v1`，11-22，GOALS A2、P14、P16、P38；11-22 晚仓库主人定默认打开，`COPILOT_TEAM=0` 关掉）。为什么：调度员只会改条件、加减景点、指定住处，用户说“中间留一天休息”“每天开车别超过 3 小时”“只住一家”“前两天大提顿、后四天黄石”，表单上没有、引擎不知道，只能排满再在说明里带过。现在几个角色来回商量：
  1. **规划 agent**（模型）读这一趟用户说过的话（换新行程时从头算，`Session.trip_from`），摘出软要求（wish，24 种，和评测的检查同一套名字），每条必须附原话片段（evidence）。代码核对：片段要真在用户说过的话里；第几天要在行程里；片区、季节性山路只认目录里有的（`attractions.json` 的 `area`、`parks.json` 新加的 `roads`）；景点名要在资料里对得上（对不上的照实说“网站没有收录”，比如大峡谷北缘）。不合格的丢掉、记在 trace 的 `team_plan.dropped`。这一趟说过的话没变、只是在问问题时不再调模型。
  2. **代码翻成引擎旋钮**：`TripRequest.prefs`（休息日、每天开车上限、每天 / 某天最多几站、几点以后出门、几点前回、最后一天几点前到、至少几次日出日落星空、至少几条徒步、一定要走的山路、不坐班车、避开危险、不去的片区、一天几个片区、某天只待一处、哪几天去哪座公园），加上 include / exclude。引擎怎么照做见 DEVELOPMENT.md 的 `generate-trip.ts`。
  3. **检查**：排出来的行程用和评测同一个判分脚本（`scripts/soft-check-lib.mjs`，经 `scripts/soft-check.mjs`）逐条判；代码自己会修的先修：“只住一家 / 最多两家”引擎没有这个旋钮，挨个试“每晚都住这家”，挑整趟开车最少的。
  4. **审查 agent**（模型）：还有没做到的，看每条要求做到没有、没做到的详情（哪天开多久、其中多少是换住处必须开的，代码算的）、现在的行程和没排进去的，从固定的几种动作里选：换轻松节奏、去掉或加回一个景点（id 必须是行程里、没排进去里有的）、合并住处、放弃这条。代码照做、重排、再查，最多 3 轮（计划书 P16 的“最多 3 轮”在这里），只留检查结果更好的版本（没做到又没放弃的少，其次没做到的少，再次太满、太晚的天少）。这一步做完，Critic 不再自己改节奏。
  5. **取舍说明**（代码写，中英文）：按要求排了哪些；哪条没完全做到、为什么（用检查的事实：第几天开多久、哪几个景点）；为了这些要求比平常的排法少去了哪些（不带软要求再排一遍比出来，`Outcome.lost`）；按要求没排的（`skipped` 的新原因 `prefs`）；山路排在哪天、往年这一天通车的把握（结果里每天新加的 `roads`）；点名要去的抽签项目（新警告 `lottery`）；资料里没有的地方。模型不写这些句子，数字不会编错。
  - 模型调用失败：规划 agent 失败就照常排（没有软要求）；审查 agent 失败就停在已有的最好版本。Node 跑不了判分脚本（走网站 HTTP、机器上没 Node）时只做第 1、2 步。
  - 只让某一天轻松些（12-02，代码做、不经过模型）：“第二天轻松一点”“最后一天别排太满”“make day 3 easier”——点了一天、又是想轻松（说休息一天的归规划 agent），按上一次排出来的那天有几站，给那天加 `dayMaxStops`（少一站，至少留一站），整趟的节奏不动（Intake 只看见“轻松”会把整趟改成轻松，这一句读完把节奏换回去）；记在 `Session.day_caps`，之后改别的也一直带着，换新行程清掉。原来线上回“节奏改成轻松”，每一天都少了。
  - trace：`team_plan`（模型输出、留下的 wish、丢掉的和原因、翻成的 prefs）、`team`（第一版每条做到没有、每一轮谁改的、改完做到没有、留没留、最后的结果、放弃了哪几条、和平常排法比少去的）。
  - 评测：`copilot/eval/soft.py`，见下面“评测”。
- **问没排进去的**（10-21）：回复里只写前 6 个“等 26 处”；问题里说到“没排”“去不了”“为什么没去”的，把完整的没排进去的清单按公园分、带原因给模型。
- **打错字反问**（10-19）：认不出的公园叫法和所有公园的叫法比像不像（`catalog.similar`，去掉“国家公园”后 difflib 相似度至少 0.6，两个字的名字首字相同也算），像就反问“你说的“奥林匹亚”是奥林匹克吗？”（`confirm_park`），回是加上、回不是不算、答别的当不是；不像的、前面已经认出别的公园的，说一声“没认出……先没算进去”，不再悄悄丢掉。不把错字当别名加进叫法表。
- **读 NPS 公告提取临时关闭**（`alerts.py`、提示词 `alerts_v1`，10-19）：`npm run alerts:fetch` 抓所有公园的公告快照（`copilot/data/alerts/latest.json`，不提交），`python -m nps_copilot alerts` 让模型一条条读：从这座公园的景点名单（`contracts/attractions.json`）里选出关了的、读出起止日期。代码核对：证明关闭的原话（evidence）要在公告里，不在就不算关闭；日期要是公告里写到的（“through Nov 19”可以算成 20 日重开）；选的景点公告里要提到（全名、名字里够特别的词或片区）。输出 `closures-latest.json` 用模型和规则（网站的 `closedByAlerts`）的并集，每条记 `found_by`。
- **公告关闭接进排行程**（`src/lib/copilot/live.ts`，10-19）：`plan_client` 调行程引擎时，`copilot/data/alerts/closures-latest.json`（或 `COPILOT_LIVE_CLOSURES` 指的文件）存在就交给它（命令行的 `LIVE_CLOSURES`；走 HTTP 时网站服务器自己设 `LIVE_CLOSURES`）。和行程页读实时公告一样只管今天起两周内出发的；清单要是新的（比“今天”早 3 天以内、不比“今天”晚），公告写了起止日期的，这趟一天都碰不到就不算，碰到了整趟都当关着。**按把握分两档**：规则也找到的（`strict`，公告标题里写着这个景点，和行程页按公告不排的规则一样）不排，`skipped` 里 `reason: closed`、附 `alert`（公告标题、链接、重开日期），Writer 说“NPS 最新公告说暂时关闭，11 月 2 日重开”；只有模型找到的照排，那一站加警告 `alertMaybeClosed` 和 `alert`，Writer 在“要注意”里说“NPS 最新公告里提到它可能关了，出发前确认”。为什么：10-19 的评测里只有模型找到的景点 10 个对 4 个（Biscuit Basin 的公告被说成老忠实泉关了），直接不排会白白少去热门景点；模型准了再放宽。仓库里人工核对过的 `closures.ts` 优先；`assumptions` 写 `live-alerts:` 或 `no-live-alerts(原因)`。评测和测试里 `COPILOT_LIVE=0`，结果才能复现。
- **只读新的、聊天时现读**（`alerts_live.py`，10-19）：读过的公告按“id + 更新时间 + 提示词版本”记进 `copilot/data/alerts/extracted.json`，同一条没改过就不再交给模型，每晚只读新出现、改过的几条；模型出错（额度用完、服务忙）的那条这次按规则算、不进缓存，下次再试。读公告的模型由 `COPILOT_ALERTS_PROVIDER`（gemini / openai / ollama / rules）定，没设时有 `GEMINI_API_KEY` 就用 Gemini 3.5 Flash Lite，没有就用本机。聊天时：`plan_client` 调行程引擎之前，两周内出发、要去的公园今天还没读过，就当场只抓这几座公园的公告读一遍，合进关闭清单（清单里每座公园记下哪天读的，`live.ts` 按要去的公园里最旧的那份看新不新）；出错就用原来的清单，trace 的 `plan.alerts` 记下读了什么
- **每晚读公告**（`.github/workflows/alerts-nightly.yml`，`copilot/scripts/alerts_report.py`）：每天加州时间 0 点（UTC 7 点、8 点各触发一次，每个加州日子第一次触发的那次往下跑：先查今天有没有别的定时那次已经读过公告；GitHub 的定时常常晚点，10-20 以前只认“加州正好 0 点那一小时”，晚一个多小时两次都会跳过）抓所有公园的公告快照（存成 artifact `nps-alerts-snapshot`，留 30 天），以前没报过的关闭公告（分类 Park Closure 或标题写着 closed / closure）记进同一个一直开着的 issue（标签 `nps-alerts`，正文里有 `<!-- nps-alerts-rolling -->`；11-20 以前是每晚开一个新的，一个多月堆了 26 个没人看）：每晚改正文，写现在还要不要改 `closures.ts`；有新公告时在下面加一条评论，评论里 `<!-- alert:ID -->` 记下报过的（以前那些 issue 的正文也算）；评测集快照里的算报过。CI 上没有模型，只用规则看一眼；用模型提取要在本机下载快照跑 `python -m nps_copilot alerts --snapshot <快照>`。新的关闭公告是模型没见过的数据，留着做 `alerts_v2` 的评测。
- **每晚的闭环**（10-20，仓库主人定的“模型提议、人来批”，不直接取代人工核对的 `closures.ts`：公告只说现在开没开，很多条目的重开日期、“要修好几年”来自各公园的路况页；`closures.ts` 也是给模型打分的标准答案）。读完公告以后接着做三件事：
  1. **抽查**：同一串模型再读评测集里固定的 26 条（`eval/alerts.py --chain --sample 26`，和 10-20 对照同一批），类型准确率低于 80% 或景点 F1 低于 0.5（`eval/baseline-alerts-canary.json`，比 MiniMax 的 92%、0.67 低一档，26 条里关了网站景点的只有 6 个）就开 `alerts-quality` issue（已经有开着的就在下面评论）。模型换了（MiniMax 额度用完换到下一家）、NPS 改了公告写法、提示词不行了都会在这里露出来。每周一（加州）跑一次、手动触发也跑，每次多约 26 次调用（10-26 仓库主人定的：MiniMax 免费档一天约 50 次，每晚都抽查会挤掉读新公告的额度）；仓库变量 `ALERTS_CANARY` 设成 `0` 就不抽查。10-20 到 10-26 这一步一次都没跑过：条件写成 `vars.ALERTS_CANARY != '0'`，变量没设时是空字符串，GitHub 比较时把空字符串和 `'0'` 都当成数字 0，于是一直当成“关掉”，改成 `format('x{0}', vars.ALERTS_CANARY) != 'x0'` 按字符串比。
  2. **提议**：`scripts/propose-closures.mjs`（`npm run alerts:propose`）把公告标题里写着景点（规则认，模型也读了的标“模型 + 规则”）、还没过重开日期、`closures.ts` 里还没有、不是季节性山路、这个月不是本来就按开放月份当关着、标题没写明是季节性（for the season、for winter、due to snow）的关闭写进 `closures.ts`（说明先用公告标题，英文表跟着加），推到 `bot/closures` 分支（11-20 起加 `--all`：不看以前报没报过，今天还有效的都提议一遍，分支每晚覆盖，没有要改的就删掉分支；以前是每晚一个 `bot/closures-<日期>`）；`npm run check:closures` 列出的“可能已经重开”“重开日子已过”也写进同一段。issue 里给一个开 PR 的链接。**每周集中处理一次**（11-20 仓库主人定的）：看公告原文，把还要收的改成中文说明、写上替代办法，`check:closures` 说可能已经重开的去官网核对，合成一个 PR 交给仓库主人合并；营地对照（`campgrounds`）和数据保质期（`data-freshness`）的 issue 也一起看。为什么不让工作流自己开 PR：仓库设置里没开“允许 GitHub Actions 创建 PR”，而且机器人开的 PR 不会触发 CI，必需的三项检查跑不了；人点链接开的 PR 照常跑 CI。
  3. **发布**：当晚的关闭清单（`closures-latest.json`）推到 `data/alerts-live` 分支（只有这一个文件和说明，每晚有变化才加一个提交）。网站的 `/api/alerts` 一小时读一次（`src/lib/alerts-live.ts`，仓库公开，读 raw 文件），返回 `extracted`；行程页的自动生成攻略和出发前表单用 `withExtracted`（`src/lib/copilot/live.ts`）：公告标题对到的关闭里，模型读出起止日期、这趟一天都碰不到的去掉，模型和规则都认、标题匹配漏掉的加上，只有模型找到的不动——和 Copilot 的规矩一样。清单旧了（3 天以上）、读不到就照旧只按公告标题。
- **商业 API 对照**（`providers.py` 的 `GeminiProvider`、`OpenAIProvider`，10-19）：同样的提示词和代码核对，只换模型。读公告这一项 GPT-4.1 mini 最准（景点 F1 0.61，本机 4B 0.33），Gemini 3.5 Flash Lite 免费、差得不多（0.54），GPT-5 nano 最差（0.14），见 [RESULTS.md](../copilot/eval/RESULTS.md)。默认还是本机模型
- **网站行程页的对话框**（`src/components/plan/copilot-chat.tsx`、中转接口 `src/app/api/copilot/chat/route.ts`，10-19）：浏览器 → 网站的 `/api/copilot/chat` → Copilot 服务（`COPILOT_URL`，默认 `http://127.0.0.1:8765`）。`GET` 看 Copilot 开着没有（要像 Copilot 的 `/health` 才算，端口上是别的程序也不算），没开就不显示对话框；`POST {text, session}` 没有会话先开一个，Copilot 重启过（会话没了）就开个新的再说一遍。`plan_trip` 的结果里多了 `trip`（网站的 Trip：每天的景点、每晚住处、攻略说明），排出行程时对话框把它原样放进行程页，页面上看到的就是 Copilot 说的那一份；第一次换掉已有的行程前问一声，之后接着说改出来的直接换，只是回答问题、行程没变的不重新放（不冲掉手动调整）。追问带选项的（选公园、机场、节奏）显示成按钮。12-02 起往下翻到行程里，底部有一条输入条，不用翻回最上面就能接着说，回复到了在输入条上面出一张小卡片。部署在 Vercel 上时连不到 Copilot，对话框不出现
- **公园名在别的地方名字里**：“冰川点”是优胜美地的景点，里面的“冰川”不当成冰川国家公园（`knowledge.inside_place_name`，记在 trace 的 `ignored_parks`）；只在那个地方属于别的公园时才不算（“大峡谷村”还是大峡谷）。

## 契约：Copilot 和行程引擎之间的约定

| 文件 | 内容 |
|---|---|
| `copilot/contracts/trip-request.v1.schema.json` | 输入（JSON Schema 2020-12）：公园（1–6 座，按用户说的顺序；要一段一段连得起来：常一起玩的 `nearby`，或者两座公园的定位点之间开车 7 小时以内，见 `src/lib/trip-parks.ts`，`parks.json` 的 `linked` 是算好的）、`startDate` 或 `month`、天数（1–14）、出发地和回程地（常用机场三字码，或者名字加坐标）、节奏、住宿偏好、同行的人（最小孩子几岁、婴儿车、老人、轮椅），以及每个字段的来源 `provenance`（用户原话 / 用户确认 / 默认值 / 推断，附原文片段）。和网站“自动生成攻略”的表单 `WizardInput` 一一对应 |
| `copilot/contracts/trip-result.v1.schema.json` | 输出：每天的日期、时区、日出日落、出发和回住处的时间、开车和活动分钟数、当晚住处、每一站几点到几点（别的时区的景点另给 `localStart`）、提醒代码（`afterHours`、`tempClosed`、`parkingFull`……，见 `src/lib/copilot/contract.ts` 的 `STOP_WARNINGS`；`familySerious` 是同行适合度给的：能去，但对同行的婴儿或老人风险高、很累，Critic 当 hard，Writer 一定会说“请务必慎重考虑”）、没排进去的景点和原因，以及这次计算的假设（`assumptions`） |
| `copilot/contracts/parks.json`、`airports.json` | 59 座公园和名胜（代码、简繁英名字和别名、时区、常用机场和开过去的分钟数 `airportMinutes`、常一起玩的公园）、86 个机场。Intake 认名字就用这两个，不在 Python 里另写一份 |
| `copilot/contracts/hant-to-hans.json` | 繁简对照表：网站同一套 OpenCC，收的是公园和城市名、`copilot/nps_copilot/` 里 `.py`、提示词、`data/*.json`、`knowledge.jsonl` 出现过的汉字的台湾、香港和标准繁体写法（不是完整的繁简字典）；本身就是简体字的不收（OpenCC 把“么”当成“幺”的繁体，以前“什么”会被转成“什幺”） |
| `copilot/contracts/knowledge.jsonl` | QA 用的资料，一行一条 `{id, type, park, title, names, text}`：公园（介绍、最适合的月份、季节、片区、机场）、景点（介绍、停留、步道长度和爬升、开放月份、关闭说明、许可、开放时间、提示、带小孩老人）、住处（说明、开到这座公园必去景点各要多久）、网站的片区（有哪几座、常一起玩的）、各州的国家公园（美国 63 座，网站没收录的也列出来；片区和州有 `members`，Intake 按它换成公园）、特别活动、临时关闭。由 `scripts/build-copilot-knowledge.mjs` 从网站数据生成 |
| `copilot/contracts/examples/` | 样例请求 |

- 这些 JSON 都是 `npm run copilot:contracts`（`scripts/build-copilot-contracts.mjs`）从 TypeScript 生成的，来源是 `src/lib/copilot/contract.ts`、`src/data/parks.ts`、`src/data/airports.ts`，`knowledge.jsonl` 还用到景点、住宿、活动、临时关闭、同行适合度和车程表，不要手改；`tests/copilot-plan.test.ts` 检查文件和代码一致。**改了 Copilot 的 Python 文件、加了新汉字、改了景点住宿这些数据都要重跑**，不然网站测试会失败。
- 改契约字段要升版本号（`trip-request/v2`），旧的评测记录才对得上。只加可选字段不升（10-18 给 TripResult 加了每天的 `returnDriveMin`、住处的 `rental` 和 `airbnbUrl`、没排进去的 `openMonths` 和 `noteZh`；给 TripRequest 加了用户的改动：`include` 点名要去的景点（去得了就当必去排，太难、太远也排；去不了的照样列在没排进去的里）、`exclude` 不去的景点、`lodging` 指定第几晚住哪家推荐住宿，id 要属于这几座公园，`plan_trip` 检查）。

### plan_trip 工具

`src/lib/copilot/plan-tool.ts`：调网站同一个 `generateTrip` 和时间线。命令行 `npm run copilot:plan`（`scripts/plan-trip.mjs`），HTTP `POST /api/copilot/plan`（`src/app/api/copilot/plan/route.ts`）。

- `reference` / `REFERENCE_DATE` 是“今天”：只给了月份时按它算最近的那个月（2026-10-16 时说 3 月就是 2027 年 3 月）。评测时一定要固定，结果才能复现。
- 请求不合格：命令行退出码 2，HTTP 返回 400，内容是 `{"error": "invalid_request", "issues": [{"path": "/days", "message": "不能大于 14"}]}`。`path` 是 JSON Pointer，Copilot 按它追问用户。
- 网站设了 `SITE_PASSWORD` 时，HTTP 接口和别的接口一样要先登录。

和行程页不一样的地方（结果的 `assumptions` 里会写，Writer 要照实说）：

- 行程页从机场到各景点的车程是浏览器里现查 OSRM；这里用预先算好的“机场 → 公园定位点 → 景点”，可能差几十分钟。不是常用机场的地点按直线距离估算。
- 不读 NPS 实时公告，只按仓库里整理的临时关闭（`src/data/closures.ts`）。要的话调用方查好，用 `live` 传进 `planTrip`。
- 只给了月份时，日出日落、班次、临时关闭按那个月 15 号起算。

## 文件

| 位置 | 内容 |
|---|---|
| `copilot/nps_copilot/intake.py` | Intake：调模型、检查片段、对话状态、追问和选项、规则补；各地说法（粤语的同行人员、节奏、确认）也在这里 |
| `copilot/nps_copilot/catalog.py` | 按 `parks.json`、`airports.json` 认公园和机场，加上常用简称（`EXTRA_PARK_ALIASES`）、英文城市名（`data/airport_cities_en.json`）、各地中文叫法（`data/regional_names.json`）；同一个叫法对上两个机场时（两个波特兰、华盛顿的两个机场）交给 Intake 追问 |
| `copilot/nps_copilot/dates.py`、`text.py` | 读日期（中文、英文的几种顺序、“二〇二七年”、“下个月”）和天数（“5天”“五日”“四日三夜”“一周”）；文本规范化（NFKC、繁转简、空格） |
| `copilot/nps_copilot/plan_client.py` | 调 plan_trip：默认直接跑仓库里的 Node 命令行（不用开网站），设了 `COPILOT_PLAN_URL` 走 HTTP |
| `copilot/nps_copilot/critic.py`、`writer.py` | Critic、Writer（模板和忠实度检查 `faithful`；NPS 公告没读到、退回旧清单时在说明最后告诉用户，`alerts_notice`） |
| `copilot/nps_copilot/snapshot.py` | 数据快照校验（Pydantic，11-22）：公园、机场、景点、回答问题用的资料、各地叫法的字段、类型和前后对不对得上；`serve` 启动时验，坏了起不来；`python -m nps_copilot check-data` |
| `copilot/nps_copilot/alerts.py`、`scripts/fetch-alerts.mjs` | 读 NPS 公告提取临时关闭：抓快照、模型提取和代码核对、规则对照、两者合并、写关闭清单（`closures_from`） |
| `src/lib/copilot/live.ts` | 关闭清单 → 行程引擎的 `LiveClosures`：两周内出发、清单是新的、日期碰得到才用 |
| `copilot/scripts/alerts_report.py`、`.github/workflows/alerts-nightly.yml` | 每晚抓公告、新的关闭公告开 issue；抽查模型（`eval/baseline-alerts-canary.json`）、提议改 `closures.ts`（`scripts/propose-closures.mjs`）、把关闭清单推到 `data/alerts-live` 分支给网站用（`src/lib/alerts-live.ts`） |
| `copilot/nps_copilot/dispatcher.py` | 调度员：给模型看的上下文、输出格式、丢掉编造的名字 |
| `copilot/nps_copilot/team.py`、`prompts/team_plan_v1.txt`、`team_review_v1.txt`、`scripts/soft-check-lib.mjs`、`scripts/soft-check.mjs` | 多 agent 协作（11-22）：规划 agent 摘软要求和代码核对（`compile_wishes`）、翻成引擎参数（`apply`）、判分（`grade`，调 Node 的判分脚本）、合并住处（`one_lodging`）、审查 agent 和最多 3 轮的商量（`negotiate`）、取舍说明（`tradeoffs`）；默认打开，`COPILOT_TEAM=0` 关掉。规划 agent 摘的每条要求，原话片段里要有说到这件事的词（`CUES`，比如开车上限要说到开车、休息日要说到休息），不然丢掉（`evidence_not_about_kind`）：默认打开后查出 4B 会把“节奏适中”读成中间休息一天、把“我想住airbnb”读成只住一家。天数按原话认（`days_said`、`said_last`）：模型只给公园不给天数（“前两天大提顿、后四天黄石”）、把 3 天行程的最后一天写成第 5 天时，代码从原话算 |
| `copilot/nps_copilot/knowledge.py`、`qa.py` | QA：在 `knowledge.jsonl` 里检索（名字命中 + BM25）、让模型只按查到的资料回答、检查回答里的数字，对不上就摘原文 |
| `copilot/nps_copilot/vectors.py`、`embeddings.py` | QA 的按意思找（11-10）：资料用 Gemini 的嵌入接口变成 768 维向量，存进 Neon 的 `copilot_knowledge_vectors`（pgvector，按型号、资料 id）；回答问题时按 `COPILOT_RETRIEVAL` 用关键词、按意思找，或者两份名单按 RRF 合起来，嵌入接口、数据库任何一步出错，或者按意思找一条都没找到（库是空的），都退回关键词；问题里点了全名、按意思找的前 20 条里却没有的景点、住处（多半是还没算向量），放到最前面（`retrieval_pinned`）。建库、更新：`python -m nps_copilot vectors sync`（只算新的、改过的，删掉资料里没有了的；`--dry-run` 只数要算几条）。逐条比距离、不建 HNSW 索引（两千来条，精确又够快） |
| `copilot/nps_copilot/graph.py` | 一轮对话按 LangGraph 的 8 节点流程图跑（12-04 将 `team.py` 拆为一级节点）：`understand` → `dispatch` / `legacy` → `team_plan`（规划 agent）→ `plan_trip`（引擎 + 判分）↔ `team_review`（审查 agent，最多 3 轮条件边循环）→ `finalize`（取舍说明 + Critic + Writer）→ `finish`（写日志 + SQLite 检查点存档）；不需排行程的轮次从 `dispatch`/`legacy`/`team_plan` 直接跳到 `finish`。每个节点调用 `pipeline.py` 同一套步骤函数，`python -m nps_copilot graph` 打出 Mermaid 流程图。 |
| `copilot/eval/tracking.py`、`copilot/eval/retrieval.py` | 评测记到 MLflow（`COPILOT_MLFLOW=1`，本机 `copilot/mlruns/` 的 SQLite，`mlflow ui --backend-store-uri sqlite:///copilot/mlruns/mlflow.db` 看）；检索对照实验（关键词 vs Chroma 向量 vs 混合，结果在 RESULTS.md） |
| `copilot/nps_copilot/tts.py`、`src/app/api/copilot/tts/route.ts` | 讲解版的配音（10-21）：本机跑 Kokoro（开源 TTS，ONNX 版，CPU 上一句一秒左右），中文用 v1.1-zh（读音按 misaki 的 v1.1 规则转成注音，“11:04”先改成“11点04分”、间隔号去掉），英文用 v1.0；`GET /tts?text=&lang=` 返回 MP3，按“文字 + 声音 + 模型”存在 `copilot/data/tts/`，同一句只生成一次；没装模型时 503，网站退回浏览器自带的声音。`/health` 的 `tts` 写着能不能用 |
| `copilot/nps_copilot/agent.py`、`prompts/agent_v1.txt`、`agent_v2.txt` | 会自己查的问答（search agent，11-14）：工具说明和输出格式、名字和日期对成网站的 id、一步步调模型和查询工具、检查回答；`COPILOT_QA_AGENT=1` 打开 |
| `copilot/nps_copilot/tools.py`、`src/lib/copilot/lookup-tool.ts`、`scripts/lookup.mjs` | 查询工具（is_open、drive_time、search，11-13 加了 season_rank、fees、sun_times、booking、crowd）：Python 认问题、地方和日期，调 Node 命令行 `npm run copilot:lookup`（读 JSON 请求，一个或一组），结果写成给 QA 模型看的几行 |
| `copilot/train/`（`make_data.py`、`train_lora.py`、`merge_lora.py`、`fetch_and_eval.sh`、`slurm/`、`apptainer/`） | 在学校集群 Explorer 上给本机模型做 LoRA 微调，只学 Intake：训练数据按公园和机场目录用模板拼、答案是确定的，和评测题像的扔掉。12-09 Qwen3.5 4B 整条路跑通（容器、训练、合并、转 GGUF、压成 Q4_K_M、放回 Ollama、六套评测），第二版数据六套都不比原版差、单句快一倍多；同一份数据微调 Qwen3.5 35B-A3B（一张 H200，`slurm/train_moe_35b.sbatch`）也六套不变差、单句快约三成，成绩见 RESULTS.md；12-09 Qwen4 35B-A3B 在 H200 上训完，不压缩、在集群上用 Transformers + PEFT 评测（`copilot/eval/hf_eval.py`，原版和微调版同一套设置，`train_lora.py --eval-after` 训完同一个进程接着评）。给组员的一步一步教程见 `copilot/train/README.md` |
| `copilot/nps_copilot/topics.py`、`copilot/contracts/topics.json`（`npm run copilot:contracts` 生成） | 普通人常担心的事（12-07，hard-v2）：认出问题在问危险（熊、野牛、悬崖栏杆、热泉、山洪、高温、山路……）、轮椅婴儿车老人小孩能不能去、带狗、手机信号、厕所，把安全模块（`src/data/safety.ts`）、同行适合度、景点说明里写了没信号的地方写成几行，和查询工具的结果一起给回答问题的模型；没问这些的问题什么都不加（不放进 `knowledge.jsonl`，免得所有问题的找资料打分都变）。网站没有的（各公园带狗的规定、厕所）老实说没有，带狗给 NPS 官网的通用说法和公园官网。search agent 打开时，危险、带狗、信号、厕所和点了名的景点的适合度算作已经查过的第一条（`site_notes`），“这座公园哪些景点适合”留给它自己带条件查。“门票多少钱”在找一次就答这条路也查 `fees` |
| `copilot/nps_copilot/providers.py` | 模型提供方：本机 Ollama（默认）、回放录好的输出（CI 用，没录到的请求直接报错）、录音、测试用的脚本、Gemini、OpenAI、OpenRouter、Groq 的 API（10-19；聊天按 `chat_provider()` 的顺序用 Gemini → MiniMax（OpenRouter）→ Qwen（Groq）→ 本机，`ProviderChain`，OpenAI 要明确设 `COPILOT_PROVIDER=openai` 才用；按免费档的每分钟次数放慢，服务忙会重试，当天额度用完直接报错；模型不认的思考、推理设置自动换下一档）、退回本机（`FallbackProvider`） |
| `copilot/nps_copilot/prompts.py`、`prompts/` | 提示词版本，见下一节 |
| `copilot/nps_copilot/pipeline.py` | 把上面串起来；每轮写一条 JSONL 日志到 `copilot/runs/<日期>.jsonl`（Docker 里是 `/data/runs`） |
| `copilot/nps_copilot/data_version.py` | 数据版本：网站数据、给 Copilot 的资料、各地叫法按内容算的 hash，公告关闭清单的快照，镜像的第二个标签（见“版本”一节） |
| `copilot/nps_copilot/monitor.py`、`copilot/scripts/check_slo.py` | `python -m nps_copilot stats`、`python -m nps_copilot slo`、`GET /stats`：按版本统计运行日志，按模型算调用、token 和花费（价格表 `PRICES`），并计算 `check_slo` 健康状态与触发阈值（`.github/workflows/slo-monitor.yml` 每天巡检线上 `/stats`，超标自动开/更新 `slo-alert` 滚动 Issue 并提醒回滚） |
| `src/components/plan/copilot-chat.tsx`、`src/app/api/copilot/chat/route.ts`、`src/lib/copilot/relay.ts` | 网站行程页的对话框和中转接口（首屏的例句分三组：有要求也能照顾（多 agent）、一句话排行程、先问问题，写在字典的 `exampleGroups`，每句的 `agents` 是在网页里试过、实际经过的角色，12-03；`relay.ts` 把 Copilot 的 NDJSON 一行行转给浏览器；一次至少交出一行，大的回复被拆成几块送到也不会卡住，12-03） |
| `copilot/nps_copilot/api.py`、`__main__.py`、`steps.py` | HTTP 服务（FastAPI：`GET /health`、`POST /sessions`、`POST /sessions/{id}/messages`，回复带 `steps`）和命令行（`chat`、`serve`、`stats`、`version`）；`steps.py` 把 trace 翻成“这一步做了什么” |
| `copilot/nps_copilot/data/regional_names.json` | 各地中文叫法（三藩市、卡加利、愛民頓、洛磯山、班芙、宰恩、傑克森……），`copilot/scripts/regional_names.py` 从维基数据和中文维基各地区的标题、重定向生成；人工补的（`MANUAL`）和排除的（`EXCLUDE`：太泛的巨杉、冰河，和网站用词冲突的红杉）写在脚本里，附原因。只用来认名字，回答用户时用网站自己的中文名 |
| `copilot/tests/` | pytest：Intake 每个修好的问题各有测试、各地写法、Critic、Writer 的忠实度检查、提示词切换、监控统计、接真行程引擎的端到端 |
| `copilot/eval/` | 评测，见下面“评测” |
| `copilot/Dockerfile`、`.dockerignore`（仓库根目录）、`docker-compose*.yml`、`scripts/smoke.py`、`scripts/rollback_demo.py` | 镜像（Node 24 + Python，行程引擎和 Copilot 都在里面，模型不在）、启动配置、冒烟测试、换镜像回滚演示 |
| `.github/workflows/ci.yml`、`release.yml` | 每个 PR 的检查；推 `copilot-v*` tag 发版 |

## 版本：一个 Copilot 版本由什么组成

| 部分 | 在哪 | 怎么定版本 |
|---|---|---|
| 代码 | `copilot/nps_copilot/`、行程引擎 `src/` | `nps_copilot/__init__.py` 的 `__version__`（和 `pyproject.toml` 一起改），git tag `copilot-v<版本>` |
| 镜像 | `ghcr.io/momomojun/team-copilot:<tag>` | 和 git tag 同名；镜像里记着构建的提交（`/health` 的 `build`，本机按源码构建的是 `local-build`） |
| 提示词 | `copilot/nps_copilot/prompts/<任务>_v<n>.txt` | 默认用哪一版写在 `prompts/defaults.json`；部署时可以用环境变量临时换 |
| 模型 | Ollama，不在镜像里 | `COPILOT_MODEL`（默认 `qwen3.5:35b-a3b-q4_K_M`，11-22 起；以前 `qwen3.5:4b-q4_K_M`） |
| 数据 | 网站数据 `src/data/`、给 Copilot 的资料 `copilot/contracts/`、各地叫法 `copilot/nps_copilot/data/` | 按文件内容算的 hash（`nps_copilot/data_version.py`，11-22），见下面“数据版本” |
| 实时公告 | `copilot/data/alerts/closures-latest.json`（一天可能变几次） | 每次排行程单独记：哪天读的、内容 hash、几条关闭 |

每轮对话的日志都记着 Copilot 版本、每个提示词的版本和 hash、数据版本、镜像的提交号、模型，事后能对上是哪个组合出的问题；`GET /health` 也报这几样。

### 数据版本

计划书承诺“每个回答都能追溯到模型、提示词、数据”（§3、§8 目标 1、2）。代码和提示词早就有版本，数据原来没有：同一句话、同一个模型，今天和上个月排出来不一样，分不清是模型变了还是景点、封路数据变了。

- **静态数据**：`data_version.current()` 把三份数据各算一个 sha256（相对路径 + 内容，换行统一成 LF，所以 Windows 签出的 CRLF 和镜像里的 LF 算出来一样），合成 12 位的 `id`。改一个字、加一个景点、改一条封路都会变；只改代码、改文档不变。服务启动后算一次（14 MB，约 0.1 秒）。
- **实时公告**：排行程那一刻交给引擎的关闭清单单独记在日志的 `plan.alerts_data`（`fetched`、`hash`、`closures`）。走网站接口（`COPILOT_PLAN_URL`）时网站用自己的清单，这里不记。
- **记在哪**：每轮日志的 `data`（和镜像里才有的 `build` 提交号）；`GET /health` 的 `data`（三份各自的 hash）和 `alerts_data`；`python -m nps_copilot version`；评测报告的 `data`、MLflow 的参数 `data_version`；`stats` 按“版本 · 提示词 · 数据”分组（11-22 以前的日志没有数据版本，照旧只按前两样分）；后台“服务”一栏。
- **镜像标签**：发版和 staging 除了原来的标签，再打一个 `sha-<提交>-p<提示词 8 位>-d<数据 12 位>`（计划书 §6 的“tag = git SHA + 提示词版本 + 数据 hash”），镜像标签 `io.npsguide.prompts`、`io.npsguide.data` 也写着。冒烟测试 `smoke.py --expect-version repo` 核对镜像 `/health` 的数据版本和这份代码一样，装错了数据就不发。
- **从一轮日志找回当时的数据**：日志的 `build` 是提交号，`git show <提交>:src/data/closures.ts` 就是那一轮用的封路数据；本机跑的没有 `build`，按 `data` 对 GHCR 上带 `-d<id>` 的标签找提交。
- 命令行：`python -m nps_copilot.data_version`（JSON）、`python -m nps_copilot.data_version --tag <提交>`（镜像标签），只用标准库。

### 提示词版本

- 任务有 `intake`、`writer`、`qa`、`dispatch`、`alerts` 五个，文件是 `prompts/<任务>_v<n>.txt`。
- **不改旧文件，新建下一版**：旧版留着才能回滚，也才能和旧的评测录音对上（回放按“任务 + 提示词全文 + 消息 + schema”的 hash 找录音，提示词改一个字就对不上）。
- 默认版本改 `defaults.json`，走 PR；已经部署的服务可以不改代码临时切换：`COPILOT_PROMPT_INTAKE=v1`、`COPILOT_PROMPT_WRITER=v1`、`COPILOT_PROMPT_QA=v1`、`COPILOT_PROMPT_DISPATCH=v1`。
- 现在默认 `intake/v1`、`writer/v1`、`qa/v2`、`dispatch/v1`（`qa/v2` 加了出行日期和英文回答的规则，10-18）。`intake_v2.txt` 是没采用的实验版本（回归集变好、开发集变差，门禁挡住了），留着演示回滚，见 [RESULTS.md](../copilot/eval/RESULTS.md)。
- 怎么试一个新版本见 [GUIDE.md](GUIDE.md#改提示词)。

### 外部服务挂了怎么办（护栏，GOALS P26）

| 挂了的 | 退路 |
|---|---|
| 一个云端模型出错、额度用完、太慢 | 按顺序换下一个，最后本机模型（`providers.py`） |
| 写说明的模型出错，或者写的东西对不上结果 | 退回模板，只用排行程的结果写（`writer.py`） |
| NPS 公告接口挂了、限流、没网 | 用上次读的关闭清单；超过 3 天的不用，只按网站整理的 `closures.ts`；两种情况都在行程说明最后告诉用户按哪天的公告排的（11-22） |
| Neon（按意思找资料）挂了、太慢 | 退回关键词找资料，照样回答（`vectors.py`） |
| 查询工具（Node）出错、超时 | 返回空结果，回答说查不到，不编（`tools.py`） |
| 有人刷接口 / 提示词注入 | 共享口令、限流与入口 Prompt 注入规则拦截（`guard.py` + `monitor.log_guard_block`） |
| 网站导出的资料坏了 | 启动时校验，起不来，冒烟测试拦住，不上线（`snapshot.py`） |

### 计划书里改了做法的几条（11-22 定的）

- **最多 3 轮的修正由审查 agent 做**（P16）：关掉多 agent（`COPILOT_TEAM=0`）时，Critic 照旧只自动改一次（只有“没说节奏、太满就改轻松”不违背用户原话）；打开时（默认），代码按用户的软要求逐条检查，审查 agent 最多 3 轮决定怎么改条件（节奏、景点、住处）或放弃哪条，每一轮改的是条件本身，所以几轮之间结果会不同（11-22 上午定“不做 3 轮”时还没有软要求旋钮）。
- **行程说明不逐句附出处**（P17）：不编由“模板只用结果 + 模型写的逐条核对、对不上换回模板”保证；出处在网站行程页每一站的“资料出处”里（官网、公告、班车时刻、核对日期）；回答问题时照旧列出处。
- **线上每一轮不进 MLflow**（P25）：评测进本机 MLflow；线上用 JSONL 日志、`stats` 和网站后台（模型、token、花费、耗时、工具调用、数据版本都有）。Modal 上没人用会关机，另开一台 MLflow 服务器要花钱、内容重复。
- **每一步用同一串模型**（P12）：`COPILOT_STEP_MODELS` 能分，默认不分。

## 评测

| 样例 | 条数 | 是什么 | 门禁 |
|---|---:|---|---|
| `copilot/eval/cases/intake-v1.jsonl` | 25 | 开发集：改代码时一直在看的 | `baseline.json` |
| `copilot/eval/cases/holdout-v1.jsonl` | 40 | 复杂情况（改口、矛盾、节假日、繁体、注入、复杂同行人员……），冻结后才跑；看过失败、修了代码，所以现在也算回归集 | `baseline-holdout.json` |
| `copilot/eval/cases/holdout-v2.jsonl` | 70 | 10-28 新写的没见过的一批（仓库主人：“测试案例过少，不够扎实”），先提交期望再跑：约四成故意刁难（不存在的日期、过去的日期、注入、不是排行程的话、否定、打错字、有好几个机场的城市、离得太远），其余是东部和海外新加的公园、相对日期、几晚、最慢一档节奏、露营和民宿、同行的人、多轮改条件 | `baseline-holdout-v2.json` |
| `copilot/eval/cases/regional-v1.jsonl` | 17 | 香港、台湾、新马的写法，先提交期望再跑；同样修过，当回归集 | `baseline-regional.json` |
| `copilot/eval/cases/conversation-v1.jsonl` | 20 组 52 轮 | 多轮对话（`eval/conversation.py` 用完整的 Copilot 一轮轮跑、每轮都查）：仓库主人两次试用的原话、指代、又改又问、加减景点、指定住处、排之前提问、闲聊、资料里没有的、英文；调度员改造的开发集 | `baseline-conversation.json` |
| `copilot/eval/alerts/`（`eval/alerts.py`） | 151 条公告 | 2026-10-19 的 NPS 公告快照和模型跑之前标好的标准答案（21 条 ambiguous）；比较规则、模型、两者合并：类型准确率、整段关闭的精确和召回、景点的精确召回 F1、日期 | `baseline-alerts.json` |
| `copilot/eval/cases/conversation-v3.jsonl` | 2 组 14 轮 | 仓库主人第三次试用的原话（波特兰附近、西雅图附近、奥林匹亚、不住酒店、看不出哪天在哪、季节对不上），先写期望再跑 | `baseline-conversation-v3.json` |
| `copilot/eval/cases/conversation-v2.jsonl` | 15 组 34 轮 | 调度员写完以后才写的多轮对话（繁体、粤语、每晚都住某处、公园里没有的地方、“那就加上它”、去掉又加回来、两座公园……），第一次跑 14/15；修了一处，当回归集 | `baseline-conversation-v2.json` |
| `copilot/eval/cases/retrieval-v1.jsonl`（`eval/retrieval.py`、`eval/rag_answers.py`） | 48 题 | 回答问题前找资料：点名的、只描述不点名的、英文的各 16 个，标准答案是资料 id，10-22 先提交再跑。`retrieval.py` 比关键词、按意思、两样合起来（前 5 条有对的、第 1 条就对、MRR）；按意思找的名单（Gemini 嵌入 + Neon）录在 `recordings/retrieval-<嵌入型号>.jsonl`，CI 回放；`rag_answers.py` 是 A/B/C 三组对照（不给资料 / 关键词 / 按意思），比回答答没答到点子上、引用对不对、编造被拦了几次 | `baseline-retrieval.json` |

| `copilot/eval/cases/agent-v1.jsonl` | 44 题 | search agent（11-13，先写期望、冻结再跑，`agent-v1.manifest.json`）：一个工具就够的 6、一句话问两件事的 8、后一步要用前一步结果的 6、按季节比公园的 9、资料加工具的 4、网站答不了的 6（`needs_web`，以后看要不要接联网搜索）、刁难的 5（注入、过去和不存在的日期、不存在的公园、让它编）；中文 40、英文 4。标准答案是 2026-11-13 按网站的查询工具（`lookup-tool.ts`）和“什么时候去”的打分（当时在 `season-guide.tsx`，现在挪到 `src/lib/season-score.ts`，算法没变）算出来的 | `baseline-agent.json`（11-14 Gemini 3.5 Flash Lite 录的，提示词 `agent_v2`：自己查 39 / 44、找一次就答 19 / 44，见 RESULTS.md） |
| `copilot/eval/cases/blind-v1.jsonl` | 100 | 12-06 新建冻结未泄露盲测集（70 座公园、多机场、无障碍、相对日期、繁简英文及注入；严禁反改代码调参）：`deepseek-flash` **83/100**、`gemini-3.5-flash-lite` **82/100** | `blind-v1.manifest.json` |

- `copilot/eval/run.py`：逐轮跑对话，比较最后的状态和 `TripRequest` 是否符合期望。`--replay` 回放录音（CI 用，不要 GPU）、`--record` 用真模型并录音、`--gate` 低于基线就失败、`--plan` 条件齐了再真的调 plan_trip、`--writer` 加 Writer 的成批评测、`--cases` 换样例文件。报告写到 `copilot/eval/reports/`（不提交）。
- 录音在 `copilot/eval/recordings/<模型>[-<样例>][-intake_v<n>].jsonl`：默认样例不加后缀，不是默认版本的提示词另加后缀，不会互相覆盖。
- `copilot/eval/plan_quality.py`：排出来的行程有没有硬问题（关闭、抽签、过了入场时间、太满）。
- 分开报：对话是否达到期望、追问类型对不对、模型调用次数和耗时、被丢掉的片段数、规则补的条数。成绩是“这一版提示词 + 代码 + 模型”组合的结果，不是模型的通用能力。
- `copilot/eval/conversation.py`：多轮对话评测，每一轮可以查状态、回复里有没有（`say` / `say_any` / `not_say`）、条件、行程里有没有某个景点、某晚住哪、某几天是不是空着（`empty_days`，休息日，12-07）、是不是清掉重来了；`--replay`、`--record`、`--gate`、`--cases` 和 `run.py` 一样。录音在 `recordings/<模型>-conversation-v<n>.jsonl`。
- **search agent 的判分**（`agent-v1`，评测脚本 `copilot/eval/agent.py`，11-14）：同一个模型、同一份录音跑两种做法——`qa`（现在的代码认问题 + 找一次就答）和 `agent`（`COPILOT_QA_AGENT=1`，出问题照样退回 qa），都直接调 `Session._ask`。录：`python eval/agent.py --record`（默认 gemini-3.5-flash-lite，录到 `recordings/agent-v1-<模型>.jsonl`；找资料按关键词，这一圈的时间上限放宽到 600 秒，免得免费档的限速让录音比回放早停，耗时另按录音里每次调用的时间加）；回放：`--replay <录音> --gate baseline-agent.json`。没查成的（认不出的地方、不对的日期）和重复的查询不算“调了”；qa 每次都找资料，算查了资料、不算进 `max_calls`；`relevant` 只看查了资料的；`found: true` 要正经答了（模型的回答，或者退回来直接给的查询结果），`found: false` 要模型自己说 found=false，或者退回来的话里老实说了没有。判分的规则逐条有测试（`tests/test_agent_eval.py`）。具体：`tools` 每组是几个都算对的工具，每组至少调了一个；`args` 是那个工具至少有一次调用带着这些参数（列表只要包含）；`min_calls` / `max_calls` 是调用次数；`facts` 每组是几种都算对的说法，回答去掉空格以后每组至少出现一种；`relevant` 是查资料时应该找到的资料 id；`recommend` 是至少点到其中 `min` 个，`not_recommend` 是这些名字出现时同一句里要有“不建议、不太合适、关、封、太冷、太热”这类否定，不然算推荐错了；`found: false` 是要老实说网站资料里没有、不能编（回答里的数字、时间照旧过 `qa.unsupported`）；`forbid` 是回答里不能出现的字。每题再记查了几步、耗时、花费，和现在“找一次就答”的做法对照。
- **软要求、多 agent 对照**（`soft-v1`，`copilot/eval/soft.py`，11-22）：30 题（10 道英文、2 道多轮，S03、S12、S22、S24、S29 是冲突或陷阱题），在写两个 agent 之前写好、冻结（`soft-v1.manifest.json`）。同一个模型跑两遍：`dispatcher`（`COPILOT_TEAM=0`）和 `team`（`COPILOT_TEAM=1`）。每题看最后一轮：状态、`checks`（排出来的行程用 `scripts/soft-check-lib.mjs` 逐条判，和审查 agent 用的是同一个脚本）、`must_say_any`（冲突题要讲清楚取舍）。录：`python eval/soft.py --record`（`COPILOT_PROVIDER=gemini` 换模型，录到 `recordings/<模型>-soft-v1.jsonl`）；回放：`--replay <录音>`；`--modes team --only S01` 只跑一部分。成绩见 RESULTS.md。
- **对照题**（`soft-v2`，11-22 晚）：20 道，10 道中文、10 道英文，用户什么软要求都没提，题里故意放了像软要求的话（节奏适中、一家四口、我想住民宿、第一次去、自己开车、听说好看、带爸妈、休假）。期望 `no_wishes`：代码核对完不能留下任何一条；报告另记模型编了几条、被代码拦下几条（`raw_wishes`）。`python eval/soft.py --cases eval/cases/soft-v2.jsonl --record`。两组的成绩、历次评测的对比在后台的“测试和评测”页（`/zh-Hans/admin/evals`，数据在 `src/data/eval-history.ts`）。
- **新样例先写期望、提交，再第一次跑**；看过失败再修代码的那一批就不再是没见过的数据，当回归门禁用，下一批要另写。

- **故障测试**（`copilot/tests/test_faults.py`，10-20）：模型超时、额度用完、服务忙、返回乱码，NPS 公告接口挂了，行程引擎拒绝请求，Copilot 要换下一个模型、退回规则或者给一句清楚的话，不让整轮报错。所有模型都出错时摘条件只靠规则读（`intake.py` 接住 `ProviderError`）。
- **混沌测试**（`python eval/conversation.py --replay <录音> --chaos 0.3 [--chaos-backup]`）：回放时按固定种子让一部分模型调用失败（`providers.FaultyProvider`），看整套还剩几成；加 `--chaos-backup` 时失败的那次换备用模型（同一份录音）。
- **漂移测试量时间**（`python copilot/scripts/drift_timing.py`）：新发一条关闭公告，量多久以后行程里不再有那个景点。
- **模型打分**（`python eval/judge.py --copilot <Copilot 模型> --judge <提供方:型号> --record | --replay | --dry-run`，10-20）：回放三组多轮对话，截下每次回答问题的资料和回答交给裁判（`prompts/judge_v1.txt`），资料里没有依据的照抄出来、打 1–5 分；8 条校准题（真回答后面加一句资料里没有的话）检查裁判可不可信；裁判最好和被打分的不是同一个模型。录音在 `recordings/judge-<裁判>-<Copilot>.jsonl`。
- **回归注入测试**（`python eval/injection.py`，11-22，GOALS P34）：故意放进更差的提示词（intake v2）、更弱的模型（Qwen3 4B、Qwen3.5 9B 的录音）、4 种坏数据（字段改名、时区写错、机场不存在、景点 id 重复），期望门禁全部拦下、对照组放行；不调模型、5 秒，CI 和发版每次都跑。
- **排行程三组对照**（`python eval/planners.py --record | --replay <录音>`，11-22，GOALS P35）：同样 30 条行程请求（从行程质量评测那 110 条里均匀挑），A 只靠模型直接排、B 模型 + 这几座公园的景点资料、C 行程引擎；三组排出来的行程用同一套规则打分（`scripts/compare-planners-lib.mjs`：对不上景点库或不在要去的公园、重复、那个月去不了、要抽签、时间排不开、一天太满、不适合同行的人、没照用户说的做），三组都不排住处；看全对的比例、每条几处违规、耗时中位数和 p95、每千次花费。录音在 `recordings/planners-<模型>.jsonl`，成绩在 RESULTS.md。

## 用户反馈（数据飞轮，12-04）

用户说这一轮不对 → 后台看得到 → 写成评测题 → 修好 → 门禁 → 看点踩少了没有。

- **点的**：对话框每条回复下面的 👍 👎（`src/components/plan/copilot-chat.tsx` 的 `FeedbackBar`）。点踩先选哪里不对（没听懂、行程不合理、回答不对、太慢、其他，可以多选、可以写一句），框里写着“反馈会和这一轮对话一起保存，用来改进 Copilot；不收邮箱、不用登录”。
- **看出来的**（用户什么都不用做）：
  - `corrected`：下一句是“不对”“我说的是……”“that's not what I meant”，Copilot 收到那句话时给上一轮记一条（`feedback.CORRECTION`）；
  - `edited_after`：Copilot 把行程放进行程页以后 15 分钟里，用户自己删景点、挪景点、标跳过、换住处、加景点（`src/lib/copilot/feedback.ts` 的 `noteTripEdit`，每种改法每一轮只记一次）；
  - `retry`：出错以后点了“再试一次”；`client_error`：网页这边连不上、出错、被限流；
  - `abandoned`：追问了、30 分钟没再回（不另外存，后台按日志算；回答问题的那一轮不算，答完 Copilot 习惯再问一句“打算什么时候去”）。
- **怎么对上那一轮**：回复里多了 `turn`（第几轮），反馈带着会话号和第几轮。网站 `/api/copilot/feedback` 转给 Copilot 的 `POST /feedback`（`copilot/nps_copilot/feedback.py`），写进运行日志旁边的 `runs/feedback/<日期>.jsonl`（Modal 上在 Volume 里）。只存原话、回复的开头（1500 字以内）、原因和那一句。按来源限流：每分钟 30 条、每天 500 条（`COPILOT_RATE_FEEDBACK_MINUTE`、`COPILOT_RATE_FEEDBACK_DAY`）。
- **后台“用户反馈”**（`/stats` 的 `feedback`，`src/components/admin/feedback-panel.tsx`）：按版本的轮数、👍 👎、点踩比例、点踩的原因、各种信号的次数；新版本上线以后点踩、纠正变多，就是该回滚的信号（和下面的监控指标一起看）。最近 40 条：这一趟前面说过的话、回复的开头、哪里不对。每条有“复制成评测题草稿”：和 `eval/cases/live-v1.jsonl` 一样的格式，这一趟说过的话一句一轮，最后一轮的期望写着 TODO。粘进 `eval/cases/` 的新文件或用 `python -m nps_copilot feedback --promote <draft.json>` 校验并合入 `copilot/eval/cases/feedback-v1.jsonl`（未删 TODO 会拒绝写入），并在 `tests/test_feedback.py` 作为 CI 门禁运行；如需线上模型回放也可按 GUIDE.md 录音。
- 旧版本的 Copilot（0.7.3 以前）回复里没有 `turn`，网站就不显示 👍 👎。

## 监控指标

`python -m nps_copilot stats [--days 7]` 读运行日志，按“Copilot 版本 · 提示词版本”分组：

| 指标 | 意思 | 变差说明 |
|---|---|---|
| planned / needs_input / error | 这一轮排出了行程 / 还在追问 / plan_trip 拒绝了请求 | 排出的比例降、追问变多：Intake 变差；出错变多：请求拼错了 |
| 耗时中位数、P90 | 每轮从收到消息到回复 | 模型或提示词变慢 |
| dropped_spans | 模型摘了原话里没有的东西、被代码丢掉 | 模型在编造 |
| rule_fills | 模型漏了、靠规则补上的条件 | 模型漏得多了 |
| writer_fallback | 模型改写的说明没通过忠实度检查、退回模板 | Writer 编造 |
| dispatched / legacy / dispatch_dropped / dispatch_errors | 调度员定了做什么的轮数 / 走原来按规则流程的轮数 / 调度员编了对话里没有的地方被丢掉的动作 / 调度员调用失败 | legacy、dropped 变多：调度员变差（提示词或模型）；errors 变多：模型服务有问题 |
| questions / qa_model / qa_not_found / qa_fallback | 排好以后的提问；用了模型的回答 / 资料里没有、说了不知道 / 回答里有资料里没有的数字，改成摘原文 | qa_fallback 变多：QA 在编造；qa_not_found 变多：资料不够或检索变差 |

后面另有一段“模型用量”（10-19 加的；每轮日志里的 `calls` 记着这一轮每次模型调用是哪个模型回答的、多少 token、多久、前面哪几个模型出了错，`providers.Metered` 记的）：

| 指标 | 意思 | 变差说明 |
|---|---|---|
| 每个模型的调用次数、出错次数 | 按真正回答的那个模型算；Gemini 出错、换 GPT-4.1 mini 回答的，算 GPT-4.1 mini 一次（“轮到它的”），Gemini 记一次出错 | 主模型出错变多、备用模型轮到的变多：免费额度不够了，或者服务不稳 |
| token（输入 / 输出 / 思考） | 商业 API 返回的 usage；本机 Ollama 的是 prompt_eval_count、eval_count | 每轮 token 变多：提示词变长了，或者模型想得更多 |
| 花费、每天花费 | 都是估算（`monitor.estimate_cost`，10-29 起不写 0）：付费的按实际价（DeepSeek 按人民币、北京时间分时段、缓存命中另算，`DEEPSEEK_CNY`，和 DeepSeek 后台扣的对得上）；免费档按它付费档的标价（`LIST_PRICES`）；本机按电费（`LOCAL_WATTS` 250 瓦 × 调用时间，每度 $0.17）；没有付费版的免费模型按同类模型的价（`REFERENCE_PRICE`）；都不是的记“不知道”。后台计费另列“实际付出去的钱”（只有付费模型） | 突然变贵：退到付费模型的多了 |

聊天时为了两周内出发的行程现读公告（`alerts_live.refresh_for`）用的 token 不在这里，只记读了几条。HTTP 服务另有 `GET /stats?days=7`，返回同样的统计（JSON），外加按天的数字、最近 30 轮和读公告的关闭清单状态；网站的后台 `/zh-Hans/admin` 读的就是它（加上 GitHub 上每晚读公告的结果），画成图表。

### 计费总账（10-28）

仓库主人要“针对所有模型的计费”：免费档的 API 在各家后台看不到用了多少，上面的“模型用量”又只算聊天。所以另记一本总账（`nps_copilot/ledger.py`）：

- **每次真的调用模型都记一行**：每一家（Ollama、Gemini、OpenAI、OpenRouter、Groq、DeepSeek）拿到回答的地方都过 `providers._billed`，回放录音、测试用的假模型不过。记的是谁调用的（`COPILOT_SOURCE`：聊天 `chat`、读公告 `alerts`、评测 `eval`、裁判 `judge`，各个入口启动时设）、哪一家哪个型号、做什么、token、多久。模型没回报 token 数的按字数估（汉字一个一个、别的四个字符一个），标 `estimated`。
- **文件**：`COPILOT_LEDGER`（默认 `copilot/runs/usage/`，Docker 里 `/data/runs/usage/`）按天一个 JSONL，不进仓库。测试里设成 `off`。
- **线上看**：线上的后台读不到本机，`python -m nps_copilot billing --publish`（`publish.py`）把最近 90 天的汇总推到 `data/alerts-live` 的 `usage-local.json`，每台机器一份、只换自己的、没变不推；`COPILOT_PUBLISH_USAGE=1` 时 `serve` 每小时发一次。
- **算钱**（`monitor.billing`）：实际花费按 `PRICES`；另按 `LIST_PRICES` 算“换成付费档要多少”（Gemini 3.5 Flash-Lite $0.30 / $2.50、Groq Qwen3.8 27B $0.80 / $4.00、GPT-OSS 120B $0.15 / $0.60、MiniMax M3.1 Flash $0.15 / $0.60，每百万 token，各家官网 10-28 的价）。DeepSeek 按人民币标价（`DEEPSEEK_CNY`），按每次调用的北京时间分高峰、空闲（高峰贵一倍），缓存命中的输入另算，1 美元按 7.1 元换算；10-28 评测的 268 次算出 ¥0.1325，和 DeepSeek 后台扣的 ¥0.13 对得上。10-29 起后台的“估算花费”不写 0：本机按电费（250 瓦 × 调用时间，每度 $0.17），只有免费版的模型按同类的 Nemotron 付费版估（`estimate_cost`）。
- **免费额度**（`FREE_LIMITS`）：OpenRouter 没充值的账户所有免费模型加起来每天约 50 次；Groq 每个模型每天 1000 次、20 万 token；Gemini 每天的上限官网不写，在 AI Studio 看；DeepSeek 没有免费档。后台看今天用了几成。
- **每晚 GitHub 上读公告的那一份**：那台机器上的总账，读完公告以后由 `copilot/scripts/publish_usage.py` 并进 `data/alerts-live` 分支的 `usage.json`（留最近 90 天）。网站后台（`/api/copilot/admin`）把它和本机服务 `/stats` 里的 `billing` 加起来，Copilot 服务没开时也看得到每晚那一份。
- **命令行**：`python -m nps_copilot billing [--days 7] [--json]`。

什么时候该回滚、怎么回滚见 [GUIDE.md](GUIDE.md#回滚)。

## 环境变量

| 变量 | 默认 | 作用 |
|---|---|---|
| `COPILOT_PROVIDER` | 聊天：Gemini 3.5 Flash Lite → Nemotron 3.5 Super（OpenRouter 免费版）→ Groq Qwen3.8 27B → DeepSeek Flash → `ollama`（`cloud_chain`）；读公告：Gemini → Nemotron 3.5 Super（推理开 high）→ Qwen3.8 27B → DeepSeek Flash → `ollama`（`alerts_chain`）。前三家是免费档（10-28 MiniMax M3.1 Flash 的免费推广期结束，换成 Nemotron），DeepSeek 按量付费，免费的都出错才轮到它（10-28 仓库主人定的“放在免费模型后面当备用”）（10-21 OpenAI 的 key 没额度了，GPT-4.1 mini 拿掉，设 `openai` 还能单独用）；前一个出错换下一个、没配 key 的跳过（`ProviderChain`）；评测：`ollama` | `ollama` / `gemini` / `openai` / `openrouter` / `groq` / `deepseek` / `replay`，设了就按设的（`deepseek` 是 10-28 加的，按量付费，默认型号 `deepseek-flash`）。顺序是 10-20 仓库主人定的“哪个稳哪个准用哪个，免费的能用就先用免费的”，按第四轮对照（RESULTS.md）。评测脚本（`eval/run.py`、`conversation.py`、`alerts.py`）也认，`--record` 录到 `recordings/<模型>…jsonl` |
| `COPILOT_MODEL` | Ollama：`qwen3.5:35b-a3b-q4_K_M`（11-22 起，约 22 GB、要 32 GB 内存；小机器设 `qwen3.5:4b-q4_K_M`）；Gemini：`gemini-3.5-flash-lite`；OpenAI：`gpt-5-nano` | 模型名（Gemini 免费档能用的有 `gemma-4-31b-it`、`gemini-3.8-flash` 等，见 AI Studio 的“速率限制”页） |
| `GEMINI_API_KEY`、`OPENAI_API_KEY`、`OPENROUTER_API_KEY`、`GROQ_API_KEY`、`DEEPSEEK_API_KEY` | — | 商业 API 的 key，写在仓库根目录的 `.env.local`（不提交）或设成环境变量；只放在请求头里，不写日志、不进录音 |
| `COPILOT_STEP_MODELS` | — | 某几步单独换模型（GOALS P12）：写成 `步骤=提供方[:型号]`，支持 `dispatch` / `intake` / `qa` / `agent` / `team_plan` / `team_review` / `writer`；单独指定的出错退回平常的顺序（`ProviderChain`），写错了直接报错。Modal 线上无本机 Ollama，线上可用纯云端路由（如 `dispatch=gemini,intake=gemini,team_plan=deepseek:deepseek-flash,team_review=deepseek:deepseek-flash,qa=deepseek:deepseek-flash`）。后台和 `/health` 的 `steps` 显示换了哪几步。读公告另用 `COPILOT_ALERTS_PROVIDER` |
| `COPILOT_PROMPT_JUDGE` | `v1` | 模型打分（`eval/judge.py`）的裁判提示词版本 |
| `COPILOT_REASONING` | `low` | OpenRouter、Groq 推理模型的推理档位：`minimal` / `low` / `medium` / `high` / `none`（不传；Groq 只认 `low` / `medium` / `high`）。DeepSeek 不设就关掉思考（快、能 temperature 0），设 `low` / `high` / `max` 打开 |
| `COPILOT_LEDGER` | `copilot/runs/usage` | 计费总账放哪（`off` 不记；在 git worktree 里默认是主目录那一份）；`COPILOT_SOURCE` 记成谁调用的（各入口自己设，一般不用管） |
| `COPILOT_PUBLISH_USAGE` | 不设 | 设成 `1`：`serve` 每小时把这台机器的计费汇总推到 `data/alerts-live` 的 `usage-local.json`，线上的后台看（`start.cmd` 设了；要能推 git）。`COPILOT_MACHINE` 是这台机器在里面的名字，不设按电脑名的 hash |
| `COPILOT_FALLBACK` | — | 设成 `ollama`：商业 API 出错（额度用完、一直忙）时这一次改用本机模型。Copilot 服务用，评测别开 |
| `OLLAMA_HOST_URL` | `http://127.0.0.1:11435` | Ollama 地址（momomojun 电脑上的便携版用 11435；自己装的默认 11434；Docker 里是 `http://ollama:11434` 或 `http://host.docker.internal:11435`） |
| `COPILOT_REPLAY` | — | 回放用的录音文件 |
| `COPILOT_URL` | `http://127.0.0.1:8765` | 网站（不是 Python）读的：行程页的对话框连哪个 Copilot 服务，写在 `.env.local` |
| `COPILOT_PLAN_URL` | — | 设了就用 HTTP 调 plan_trip，不跑 Node 命令行 |
| `COPILOT_LIVE_CLOSURES` | `copilot/data/alerts/closures-latest.json` | NPS 公告关闭清单（`python -m nps_copilot alerts` 写的），文件在就交给行程引擎 |
| `COPILOT_LIVE` | `1` | 设成 `0` 不用公告关闭清单，也不在聊天时现读公告（评测、测试里默认关掉） |
| `COPILOT_ALERTS_PROVIDER`、`COPILOT_ALERTS_MODEL` | `alerts_chain` 的顺序（见上面 `COPILOT_PROVIDER`） | 读公告只用这一个模型（`gemini` / `openai` / `openrouter` / `groq` / `ollama` / `rules`），和聊天用的模型分开设；每晚 GitHub 上那次传进 OpenRouter、OpenAI、Gemini 三把 secret，一把都没有就用 `rules` |
| `LIVE_CLOSURES` | — | 行程引擎（`npm run copilot:plan`、网站的 `/api/copilot/plan`）读的关闭清单路径；`plan_client` 会自动设 |
| `COPILOT_RUNS` | `copilot/runs` | 运行日志目录 |
| `COPILOT_PROMPT_INTAKE`、`COPILOT_PROMPT_WRITER`、`COPILOT_PROMPT_QA`、`COPILOT_PROMPT_DISPATCH` | `defaults.json` 里的 | 临时换提示词版本，比如 `v1` |
| `COPILOT_TTS_MODELS`、`COPILOT_TTS_CACHE` | `copilot/models/kokoro`、`copilot/data/tts` | 配音模型放在哪、生成过的语音存在哪（都不提交） |
| `COPILOT_TTS_VOICE_ZH`、`COPILOT_TTS_VOICE_EN` | `zf_003`、`af_heart`（10-21 仓库主人试听后挑的） | 配音用哪个声音（中文 v1.1-zh 有 100 多个：`zf_` 女声、`zm_` 男声；英文 `af_` `am_` 美式、`bf_` `bm_` 英式） |
| `COPILOT_GRAPH` | `1` | 设成 `0` 不用 LangGraph（直接调 `Session.send`，会话只在内存里） |
| `COPILOT_SESSIONS_DB` | `copilot/data/sessions.sqlite` | LangGraph 检查点（对话存档）放在哪 |
| `COPILOT_MLFLOW` | — | 设成 `1`：评测脚本把成绩记到本机 MLflow |
| `COPILOT_RETRIEVAL` | `bm25`（Modal 上 `vector`） | 回答问题前怎么找资料：`bm25` 关键词（CI 的回放门禁也走这条）/ `vector` 按意思 / `hybrid` 两样按 RRF 合起来（11-10；跑分里单用按意思找最好，线上用 `vector`，见 RESULTS.md）。按意思找要 `DATABASE_URL`、`GEMINI_API_KEY`，没有或出错都退回关键词，日志里记 `retrieval_fallback`；`/health` 的 `retrieval` 只报设置，不查数据库 |
| `DATABASE_URL` | — | Neon 的连接串（和网站存账号、行程的是同一个库）：按意思找资料的向量存在这里。Modal 两个环境的 Secret `nps-copilot` 里都要加 |
| `COPILOT_EMBED_MODEL` | `gemini-embedding-2` | 按意思找用的嵌入型号：`gemini-embedding-2` / `gemini-embedding-001`（两个都存在 Neon 里；11-11 按 `eval/retrieval.py` 的成绩选了 2） |
| `COPILOT_EMBED_BATCH`、`COPILOT_EMBED_RPM` | `100`、`60` | 建库时一次送几条、每分钟最多送几次。免费档按每分钟的量限，11-10 一批 100 条（约 3 万 token）一直被 429 挡回来，建库时用 `50`、`1` |
| `COPILOT_OLLAMA_EMBED_MODEL`、`COPILOT_CHROMA` | `bge-m3`、`copilot/data/chroma` | 10-22 检索对照实验（`eval/retrieval.py --backend ollama`）用的本机嵌入模型和 Chroma 向量库放在哪 |
| `COPILOT_TOOLS` | `1` | 设成 `0`：回答问题时不调查询工具，只按资料回答（对照实验、出问题时回滚）；会自己查的那一圈也不走 |
| `COPILOT_QA_AGENT` | 不设 | 设成 `1`：回答问题时让模型自己选查询工具、查几步再答（`agent.py`，11-14）；出问题退回原来的找一次就答 |
| `COPILOT_AGENT_BUDGET_S` | `20` | 会自己查的那一圈最多多少秒，到了就不再调模型 |
| `COPILOT_CHAT_TIMEOUT` | `20` | 聊天时每次调商业模型最多等几秒，超时不重试、直接换顺序里的下一个（10-21：Gemini 偶尔 70 多秒才回，第一句话要等一分多钟）；评测、每晚读公告不受影响 |
| `COPILOT_ALERTS_BUDGET` | `12` | 聊天时现读公告最多等几秒：没读过的几条同时交给模型，到时间还没读完的按规则算、不进缓存（10-21：一次排行程读公告用了 49 秒） |
| `COPILOT_DISPATCH` | `1` | 设成 `0` 关掉调度员，每轮都走原来按规则的流程（对照实验、出问题时回滚） |
| `COPILOT_TEAM` | `1` | 多 agent 协作（规划 agent 摘软要求、审查 agent 最多 3 轮商量，`team.py`，11-22；11-22 晚起默认打开）；设成 `0` 关掉。单元测试默认关（`tests/conftest.py`，别的测试写好的假回答没有它那次调用），`test_team.py` 自己打开 |
| `COPILOT_BUILD_SHA` | — | 镜像构建时写入，`/health` 显示 |
| `COPILOT_TOKEN` | — | 设了就要请求头 `X-Copilot-Token` 等于它（`/health` 除外），不对返回 401（`guard.py`，10-21）；放到公网（Hugging Face Spaces）时用，网站的中转（`src/lib/copilot/upstream.ts`）读同名变量带上。没设不检查 |
| `COPILOT_RATE_MINUTE`、`COPILOT_RATE_DAY` | `20`、`300` | 每个来源（网站中转透传的 `X-Forwarded-For`）每分钟、每天最多发几句话（`POST /sessions/{id}/messages`），超了 429 + `Retry-After` |
| `COPILOT_RATE_TTS_MINUTE`、`COPILOT_RATE_TTS_DAY` | `120`、`3000` | 配音（`GET /tts`）每个来源的上限 |
| `COPILOT_RATE_GLOBAL_DAY` | `2000` | 所有人加起来每天最多发几句话，免得免费额度被刷光；设成 `0` 不限 |
| `PORT` | `8765` | `serve` 的默认端口（Hugging Face Spaces 用 7860） |
| `COPILOT_TAG`、`COPILOT_PORT`、`OLLAMA_MODELS` | `latest`、`8765`、Docker 卷 | 只给 docker compose 用：用哪个版本的镜像、本机端口、已经下好的模型目录 |

## 模型参数

和 `experiments/local-model-validation` 的实验一样：温度 0、种子 42、`num_ctx` 4096、`num_predict` 512（Writer 1536，7 天的行程说明 512 会被截断）、`top_k` 20、`top_p` 0.95、关思考（`think: false`；gpt-oss 关不掉，给 `low`），输出用 JSON Schema 约束。为什么用 Qwen3.5 35B-A3B（以前 4B）见 [PROJECT.md](PROJECT.md#模型)。
