# 11-28：口语英文实测和修复（分支 `fix/casual-english`）

- 为什么做：仓库主人让“用英语多测一些，口语化测一下”（11-27 定了：线上测试不用完免费额度就行）。
- 怎么测的：直接打 staging 的 Copilot（0.7.2，合并 #138、#139 以后自动部署，Gemini），14 段对话、35 句，大约 110 次免费调用：缩写和错字（w/ my gf、4ish days、tmrw、smth、u、lol、or nah）、带老人和孩子、先问问题、说到一半改主意（3 天改 4 天、不去 Delicate Arch）、节日（over thanksgiving）、“wherever's closest”、北极光、西雅图周末。
- 做得对的：老人自动改轻松、a week、tmrw、“rainier sounds good”、“ok the first one”、“skip Delicate Arch, my knees lol”、北极光推荐三座、西雅图附近三座、Glacier 那段审查 agent 出场（#139 修好以后第一次在线上看到）。
- 找出来、修了的（都是规则，`intake.py`、`dates.py`、`qa.py`、`writer.py`）：
  - 孩子年龄：“two kids (4 and 7)”“my 4 and 7 year olds”“a 6 y/o”；原来问了一遍几岁，排出来的行程孩子丢了。
  - 日期：月份加“the 4th”；写了年份的节日（感恩节、Memorial Day / Labor Day 长周末、圣诞、跨年、独立日、国庆）换成具体日子。没写年份的节日、上中下旬（late june、6 月底）先做了又撤回：holdout-v1 的 H07 圣诞、H08 国庆期望先追问，H09“6月底”期望只算月份，是定好的设计，回放门禁从 37 掉到 34。
  - 天数：4ish days、a long weekend；节奏：go hard、hardcore、all-out、cram；机场：wherever's closest / nearest（这座公园第一个常用机场，`pick_option` 回答追问时也认）。
  - 英文问句：is、can、do、will 等要在句首（或者 hey、yo、so 后面）才算；“can u plan me…”这种是请你排；“maybe 4ish days?”问号挂在天数后面不算。原来句子里任何地方出现都算，search agent 抢先回答，有一次自己编了一份行程。
  - 景点名：模型把“angels landing”放进了公园，原来先反问“是不是海峡群岛”（相似度 0.62），改了一半又变成“没收录 angels landing”；现在按景点所在的公园算（`attraction_park`）。
  - `writer.lodging_changes`：前后有一边是回程地（开回机场那天）的不算换住处，英文回复里不再出现中文机场名。
- 验证：`tests/test_rules.py` 加了 9 组（孩子年龄、天数、节日、the 4th、最近的机场、go hard、景点名、英文问句、回程地），579 个测试、十一组回放门禁、ruff 都过；本机用 Gemini 重跑出过问题的 9 段（约 45 次调用），都对了。
- 还没修的：
  - search agent 偶尔没组织好回答，退回把查询工具的原始结果给用户（“From the site's data: - For month 3: 14 best, 12 fine…”），本机重跑“idk where to go… in march”时碰到一次，模型偶发；
  - “how far is it from LA to joshua tree”答不出：查车程的工具只认景点、住处，不认城市、机场（网站有机场到公园的车程）；
  - “skip Delicate Arch”以后住处跟着换成了蒙古包帐篷（引擎重新挑的），回复里列了三晚换住处，读着像改多了；
  - 这 14 段可以整理成下一批考题（live-v2），先提交期望再跑。
