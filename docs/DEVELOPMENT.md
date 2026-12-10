# NPS Guide 开发文档

网站的技术参考：代码结构、数据脚本、数据源和整理数据时的注意事项。项目介绍见 [README](../README.md)；**怎么安装、运行、测试、部署**见 [GUIDE.md](GUIDE.md)；项目现状见 [PROJECT.md](PROJECT.md)；Copilot 的技术参考见 [COPILOT.md](COPILOT.md)。

## 测试是怎么写的

用 Node 自带的测试工具（`node --test`），Node 24 能直接跑 TypeScript；`tests/register.mjs` 补上项目里不写扩展名的相对路径和 `@/` 别名（测试只能引用 `.ts`，不能引用带 JSX 的 `.tsx`）。自动生成攻略的测试和行程页用一样的输入，弗雷斯诺到优胜美地、盐湖城到拱门和峡谷地各景点的车程（OSRM 查好、按车速校正过）存在 `tests/fixtures/`，其他机场按直线估算。改了排行程、生成攻略的逻辑，或者整理了景点数据之后跑一下；数据变了导致个别断言不再成立时（比如某个景点改了停留时间），看清楚是不是真的退步了再改测试。

## 代码结构

| 位置 | 内容 |
|---|---|
| `src/app/[locale]/` | 页面：首页、公园页 `parks/[code]`（概览、活动、预约、景点、徒步、博主、更多攻略、明星、影视、实时信息各自一页）、行程页 `plan`、什么时候去 `when`、博主路线 `routes`、机票 `prices`、租车 `prices/car`、油价 `prices/gas`、榜单 `rankings`（游客人次、设立时间、媒体推荐、世界遗产各自一页）。`zh-Hans` 简体、`zh-Hant` 繁体；`src/proxy.ts` 按浏览器语言跳转 |
| `src/proxy.ts`、`src/lib/site-auth.ts`、`src/app/[locale]/login/`、`src/app/api/login/` | 访问密码：设了 `SITE_PASSWORD`，没登录的页面跳到登录页、接口返回 401；登录后存一个一年有效的 HttpOnly cookie（值是密码的哈希，改密码就全部失效）。图标、manifest、service worker 这些静态文件不拦 |
| `src/i18n/en/`、`scripts/i18n-en.mjs`、`docs/ENGLISH.md` | 英文版（`/en`）：给英语母语读者另写的，不是逐句翻译，写法见 [ENGLISH.md](ENGLISH.md)。界面文案在 `en/dictionary.ts`（和中文字典同样的结构，类型检查保证不漏键）；数据里的中文（景点介绍、提示、同行适合度、公园介绍、封路、住宿……）按原文查 `en/content/<组>.ts`（中文原文 → 英文），`localize(text, "en")` 查不到时先显示中文。`npm run i18n:en` 从数据里找出要显示的中文、给每组补上待写的空条目（中文改了就会多出新的空条目），`tests/i18n-en.test.ts` 检查已经写完的批次没有漏写、英文里没有混进汉字。英文模板里 `{n|day|days}` 按数字选单复数，`{m:month}` 写英文月份名；单位用英制（`units.km` 用 `{mi}`、`units.meters` 用 `{ft}`、温度用华氏那组占位符）；顿号、冒号、括号、星期这些都在 `units` 里，代码里不要写死中文标点。英文版的 NPS 公告直接显示原文 |
| `scripts/rekey-zh.py`、`scripts/check-en.mjs`、`docs/archive/audit/`、`docs/archive/agent-briefs/` | 改中文原文时用 `rekey-zh.py` 同时改英文表里的键（直接改中文会让英文失效）；`check-en.mjs` 检查某几组英文有没有空值、汉字、没换英制的数；`docs/archive/audit/` 是按官方资料核对事实的逐园记录（改了什么、来源），`docs/archive/agent-briefs/` 是交给 AI 助手做数据整理、翻译、核对时的任务说明（等于这些数据的 prompt 版本） |
| `src/i18n/` | 界面文案。简体撰写，繁体用 OpenCC 自动转换（台湾用语，“米”转“公尺”）。`fill` 填占位符时，汉字紧挨着英文字母、数字开头或结尾的值会自动补空格（“要走{road}” → “要走 Stevens Canyon Road”），模板里中文地名、景点名前后不用再写空格；数字、金额两边照旧写空格 |
| `src/data/parks.ts` | 所有公园：特色介绍、园内片区、定位点、时区、常用机场、常一起玩的公园（`nearby`）、非居民附加费、住宿建议。`kind: "site"` 是园外名胜（羚羊峡谷、马蹄湾、纪念碑谷、波浪谷），页面上和国家公园分开列；`country: "CA"` 是加拿大的公园；`agency` 写归谁管；只能飞进去的公园（卡特迈、科伯克谷）gateway 是开车能到的出发城镇，首页地图的圆点画在 `mapAt` |
| `src/data/fees-manual.ts` | NPS 门票接口里没有的门票：加拿大的国家公园（按天收、加元，汇率 `CAD_TO_USD`）和园外名胜（部落公园、BLM、城市停车场）；预算里按一车和按人取便宜的 |
| `src/data/activities.ts` | 各公园的特别活动、节庆和季节现象（火瀑布、天文节、游船、漂流、骑马……）：月份、怎么预约、2026 年的特殊情况 |
| `src/app/[locale]/activities/`、`src/components/activities/`、`src/lib/activity-cards.ts` | 活动页（11-21 仓库主人要把活动突出出来）：`/activities` 是这个月的，`/activities/1`–`12`、`/activities/all`（全年都有的）按月份。一年里只有四个月以内的算“限时”（`LIMITED_MONTHS`，照片上金色角标），限时的排前面，同样限时的按公园热门程度（`src/lib/park-popularity.ts`：各景点 Google 评论数加起来，首页、全部公园页也用它）；先列“这个月最值得的”（限时里最热门的 6 个），再按片区列全部，每条有今年的特殊情况、怎么参加（点开看）、景点和官方页面。页头照片用这个月最值得的第一个活动的景点照片，每个月不一样。首页米色下半页的第一段是这个月的活动（前 8 个，点进活动页对应的那一条） |
| `src/data/airports.ts` | 各公园常用机场的位置，自动生成攻略时当出发 / 回程地 |
| `scripts/build-asian-groceries.py`、`scripts/asian-names.mjs`、`scripts/data/asian-groceries.json` | 亚洲超市补漏：Python + duckdb 读 Overture Maps 的地点数据，按 `asian-names.mjs` 的店名规则（OSM 那边也用它）挑出各公园补给范围里和常用机场附近的亚洲超市，人工排除的写在 EXCLUDE；结果存成 JSON 提交进仓库，`data:services` 合并时不需要 Python |
| `src/data/attractions/` | 每个公园一个文件的景点数据；`*.generated.ts` 由脚本生成，不要手改；照片在 `gallery.ts` 合起来：Commons 的（`gallery.generated.ts`）在前、NPS 官方的（`gallery-nps.generated.ts`）补在后面，一个景点最多 8 张；`google.ts` 是 Google Maps 评分和评论数的手动快照（10-28 起只给非徒步的景点用：`index.ts` 里徒步不挂 Google 数据，`hotRank` 只在非徒步之间排；徒步的评分、评价数、`hikeRank` 只来自 AllTrails，对错路线的（`alltrails-doubtful.generated.ts`）连 AllTrails 也不挂，`alltrailsParkTop` 里也去掉和这些景点的对应；`src/lib/popularity.ts` 的 `popularRank` 取名次（徒步看 `hikeRank`、别的看 `hotRank`），`byPopularity` 按热度排时两边名次交替，景点页、公园概览的亮点、行程页、Copilot 的查景点、评测脚本里的“有名”都用它）；`route-fixes.ts` 修正 OSRM 明显估错的个别砂石路车程（`routeAt`：OSRM 路网缺了一段路、会把出发点吸到别处的，算车程时换一个点再补上缺的分钟数，比如奇里卡瓦山上的 Bonita Canyon Drive；同一段缺了的路上的几个点之间按固定分钟算） |
| `src/data/lodging.ts` | 各公园的推荐住宿：园内酒店、门户小镇和民宿区（`rental`，Airbnb 整套房子集中的地方）；有 `airbnb` 地名的会按行程日期生成 Airbnb 搜索链接；车程已算进车程表 |
| `src/data/lodging-seasons.ts`、`src/lib/lodging-season.ts` | 住处和营地的营业季节、临时关闭：只收季节性营业的（园内酒店、帐篷木屋、阿拉斯加和加拿大落基山的夏季旅馆、东部山上的旅馆，以及季节性营地），全年营业的不写；每家写营业的晚上（MM-DD，可以几段、可以跨年）、哪一年的日期、官方来源和核对日期。临时关闭（`closed`，YYYY-MM-DD；没公布重开日期的核对后 90 天内当关着）现在有大峡谷南缘 2026 年山洪后的两处旅馆，以及雷尼尔山 Ohanapecosh 营地 2026 年整年关闭。`lodgingOpenOn(id, 入住日期)`：自动生成攻略每晚只在营业的里面挑（都关了才照旧；选“露营”时夏季营地关了会回落到营业的酒店），行程页的推荐把这晚不营业的排到最后、标“这晚不营业”，一键安排住宿不选它们；用户自己选了的，那晚提醒什么时候营业。只定了月份时按那个月的 15 号算 |
| `src/lib/planner.ts` | 排行程：公园内按路线排序（从哪来、回哪去都知道、公园不超过 6 个时，各种公园先后顺序都试一遍（6 座约 720 种，14 天的行程 4 秒左右），取总车程最短的）→ 按天切分（让最累的一天尽量轻松，一样时选更平均的；最累那天不到 10 小时的都算一样、比平均，不会为了让最累的一天少半小时就从住处折回去看顺路的景点；没景点但要换住处的一天也算车程，第一天就要从机场开很远的也算；第一个景点半天能开到的，第一天不空着）→ 当天按日出日落排顺序（一天六个景点以内逐一比较所有顺序，多的从路线顺序出发一站一站挪着找；游客中心按 9:00–17:00、游船导览这类没写最佳时段的体验按 8:30–18:30，早到了等开门，排顺序时尽量别等，到的时候已经关门或者只剩不到一刻钟会提醒；景点写了 `hours` 的按自己的时间，比如卡尔斯巴德洞窟 9:30–14:30 进洞、石化林 8:00–17:00，过了最晚入场或关门时间会提醒；只在日落、晚上才有的体验（日落漫步、星空）要排在当天最后，不在最后会提醒（`offTime`），最后一站是星空、前一站是日落观景点的先看日落再看星空；回住处越晚越不好；旺季早上就停满的停车场（`src/data/parking.ts`）尽量排在当天第一站，开始的时候多半已经满了（停满以后、又有空位以前；官方没说几点有空位的按下午 5 点算，等日落、等班次的按开始的时间看）按多开 90 分钟的车算，同一个停车场的几个景点一天只看第一个；第一站的停车场一早就满就提早出发、停满前 15 分钟到，最早 6 点，刚落地的那天、6 点出发也赶不上的（落基山 Glacier Gorge 天一亮就满）不提早，只提醒别的办法；有这类景点的一天，排顺序时另外从“看日出的、停车场早满的放前面”出发各找一遍）；专门看日出的体验（哈莱阿卡拉山顶日出）只能排在当天第一站，早上开车 2.5 小时以内都赶日出（一般的日出观景点 1 小时以内），排到别的时间提醒；早上从前一晚住处出发、晚上回当晚住处都算进去；班车季私家车开不进去的景点按“开到换乘点 + 等车 + 坐车”算，赶不上末班车会提醒，这些景点不看停车场（行程里第一次开到换乘点时说一下换乘点怎么停车） |
| `src/data/roads.ts`、`src/lib/roads.ts` | 季节性山路（Tioga Road、冰川点路、向阳大道洛根山口段、20 号公路山口段、雷尼尔山两个山口和 Sunrise Road、Stevens Canyon Road、拉森公园公路、落基山 Trail Ridge Road 和 Old Fall River Road、火山口湖东西环湖路和北入口路、国王峡谷 180 号公路（Hume Lake 路口到 Cedar Grove，11-21 加的，历年日期按 NPS 路况页存档和 Caltrans 新闻稿整理）），只记了关闭日、没查到开通日的年份秋天按关闭日算：路名、说明、要走这条路的景点；历年开通、关闭日期在 `roads.generated.ts`。按最近 20 个正常年份（疫情、修路、山火的年份不算）算出某一天往年通车的比例：8 月 15 日前按开通算，之后按关闭算，当年已经知道的按当年说（不算统计的年份也按它说，比如 2026 年 Sunrise Road 因山火 8 月 7 日起封路）；有记录的年份不到 8 年就不估（`ROAD_MIN_KNOWN`，雷尼尔山这两条路秋天的关闭日大多只公布过计划日期，秋天按景点的开放月份算）。文案里满 20 年说“近 20 年”，不满的说“有记录的 14 年”（`recordYears`）。行程里每天第一个要走这条路的景点下面说一次，不到一半的年份通车用警告色、总览里提醒并建议挪到把握大的那天；定了日期的自动生成攻略按出发这几天里把握最大的一天挑，不到一半就不排。`attractions` 是路通了就能去的（定了日期不再按开放月份算），`afterRoad` 是路通了还要等步道化雪的（两个都看）。`around`：车程表是 OSRM 按路网算的，不知道路冬天封了；这几条贯穿公园的路（Tioga Road、向阳大道洛根山口段、20 号公路、拉森公园公路、Trail Ridge Road、火山口湖北入口路）封着的日子里，路两侧的住处、景点之间按“开到这侧出入口 + 绕到园外 + 从那侧出入口开过去”算（`aroundMinutes`），排顺序、分天、选住处都用；向阳大道没通时东西两侧之间走 2 号公路（东侧经 East Glacier、西侧经 West Glacier），路边的 Goat Lick 两边都不算绕（`neutral`）。公园页画出最近 15 年每年的通车时段 |
| `src/data/shuttles.ts`、`src/lib/shuttle.ts` | 班车季只能坐班车的路（锡安峡谷景观道、大峡谷 Hermit Road 和 Kaibab Rim、马里波萨巨杉林、红杉 Moro Rock 周末、班夫梦莲湖、Kennecott……）：季节、首末班车（有的跟着日落走）、每站坐多久、换乘点在哪；同一站的几个景点之间按走路算；`carFree` 的线（Kennecott）连住处也不通车，住在线上的去线外也要先坐回换乘点。数据由研究整理，时刻表年份写在 `scheduleYear` |
| `src/data/tours.ts`、`src/lib/tours.ts` | 有固定班次的游船、导览团（冰川 Many Glacier 游船和红色老爷车团、基奈峡湾的几条游船、北瀑布 Diablo 湖游船、幽鹤 Lake O'Hara 巴士、Kennecott 选矿厂导览）：每段日期的班次、要提前多久到；排行程时按“提前报到 + 等下一班”开始，最后一班赶不上（`missDeparture`）和这天根本不开（`noService`）分别提醒，景点卡片上列出这天的班次。这类景点的停留时间是从开船、发车到回来，不含提前报到。当天第一站是只有清早一班的（比如西北峡湾 8:30 开、要提前 1 小时到），按平常 8 点出发赶不上就提早出发（最早 5 点）；只在某几天开的（Diablo 湖游船 7 月每周三到周日）排时间线不看星期，定了日期的自动生成攻略和景点卡片按星期算。自动生成攻略把赶不上最后一班当成太满，排到不开那天的挪到开的日子（和季节性山路一样），挪不过去的列为没时间；出发这几天都不开的列为去不了，说明里写几号到几号才开 |
| `scripts/road-events-lib.mjs`、`scripts/road-events.mjs`、`src/components/park/road-events-section.tsx` | NPS 道路事件（WZDx 4.1，`developer.nps.gov/api/v1/roadevents`，11-22 接上）：哪条路从哪天起封、全封还是半封、封的是哪一段。发数据的 13 个单位里和网站有关的 6 座（优胜美地、红杉与国王峡谷、火山口湖、拉森、雷尼尔山、大烟山）。同一件事拆成很多段，按公园 + 路名 + 起止日期合并；“封到哪天”大多是占位的、标着没核实，不当重开日，路通了条目就从接口里消失。路名很笼统（雷尼尔山冬季那条里有 Paradise Valley Road，只是天堂一带的小环路），所以不按坐标判断，只认 `ROAD_MAP` 里核对过的路名 → 季节性山路（`roads.ts`）或几个景点，对不上的列在 `unmapped`，只在公园页“实时信息”里显示。转成和公告关闭清单同样的格式（`toClosures`），每晚的 workflow 抓了发到 `data/alerts-live` 分支的 `road-events-latest.json`；网站（`alerts-live.ts` 的 `getExtractedClosures`）、Copilot（`plan_client.road_events`，12 小时以内的不重下）都和公告的清单合在一起用（`live.ts` 的 `mergeExtracted`），两周内出发的行程不排封着的路上的景点。每晚另记 `road-history.json`：每条季节性山路这一季哪天开始封、哪天发现又通了；`npm run roads:sync` 换成往年日期写 `scripts/data/road-observed.json`，`npm run data:roads` 并进往年数据（官方表里已有的年份不覆盖）。`tests/road-events.test.ts` |
| `src/data/closures.ts`、`src/lib/closures.ts` | 临时关闭（施工、山洪、山火、火山活动）：关闭的景点、从哪天起、预计哪天重开、原因和替代、来源、核对日期；`closureOn` 看某天关没关（没公布重开时间的核对后 90 天内当关着，`longTerm` 的一直当关着；写了 `weekdays` 的只在每周那几天关，比如大烟山 Cades Cove 5–9 月的周三不让车进），`closedAllDays` 看出发这几天是不是都关着。自动生成攻略的 `closedKind` 和季节性山路、开放月份、游船班次一起判断去不去得了 |
| `src/data/suitability/`、`src/lib/suitability.ts`、`src/components/attractions/family-fit.tsx` | 同行适合度：每座公园一个文件，景点 id → 建议几岁以上的孩子（`kidsFromAge`，0 是背着抱着的婴儿也能去）、官方年龄下限（`minAge`）、婴儿车、轮椅、老人（体力一般）能不能去、危险（悬崖无护栏、铁链梯子、地热、山洪、急流冷水、高温、高海拔、野生动物、偏远、晕机晕船）、说明和官方来源。`fitFor` 按同行的人（最小的孩子几岁、婴儿车、老人、轮椅）判断：孩子不到建议年龄或官方下限、轮椅去不了、老人不建议的是 `no`，自动生成攻略不排、攻略说明里列出来（`skipped.unsuitable`）；婴儿车推不了、要有人协助、量力而行、带孩子或老人要小心的危险是 `caution`，照排、行程里那天那个景点下面提醒。景点卡片上都显示，公园页能按“带小小孩能去 / 老人轻松 / 轮椅能到”筛选。`tests/suitability.test.ts` 检查每个景点都标了、有危险或不适合的都写了说明 |
| `src/data/safety.ts`、`src/lib/safety.ts`、`src/components/park/safety-section.tsx`、`src/app/[locale]/safety/`、`src/app/[locale]/parks/[code]/safety/` | 安全（11-22，GOALS O63，组员 Tianyue 提的）：15 种危险（熊、野牛、驼鹿和马鹿、美洲狮、毒蛇、短吻鳄、坠落、溺水和冷水、山洪、高温、地热、雷电、高原反应、失温、开车），每种写实际有多常见、怎么防、遇到了怎么办、官方资料提到的公园和在哪，近几年官方通报的事件（熊、野牛、马鹿、美洲狮，2026 年的 5 条另外逐条打开核对过），中英文都写了（繁体由简体转换）；只用 NPS、Parks Canada、NWS、CDC 的页面，转述不照抄，只有新闻报道的事件标“新闻报道”（班夫 2023 年），没有官方说法的（羚羊峡谷山洪、波浪谷中暑）不放，没有官方出处的急救说法删掉了。全站的 `/safety` 页最上面是 NPS 死亡记录的统计（2014–2019 年按 NPS 表格数的）；公园页的“安全”列这座公园要注意的，再按危险列同行适合度里标了危险的景点（`attractionHazards`），附公园官方的安全页面（70 座都有，`parkSafetyPages`）。`tests/safety.test.ts` 检查中英文齐全、公园代码存在、事件链接是官方的。`SAFETY_CHECKED` 之后要复查 |
| `src/data/bookings.ts`、`src/lib/booking.ts` | 要提前订的：园内住宿、营地、许可证抽签、入园预约、船票和团，各自的开放规则（滚动开放、每月整段放、按季抽签、按月抽签、提前几天、固定日期）；按行程日期算出哪天开订、还剩几天，生成 .ics 日历提醒。针对没收录的地方（营地等）的规则只在公园页列出 |
| `src/lib/trip-parks.ts` | 几座公园能不能排进同一趟（10-22）：一段一段连得起来就行，每一段要么是常一起玩的（`nearby`），要么两座公园的定位点之间开车 7 小时以内（`DAY_DRIVE_MIN`，按 `interParkTravel`）；一趟最多 6 座（`MAX_TRIP_PARKS`）。比如死亡谷 + 红杉与国王峡谷（约 6 小时）、锡安 + 布莱斯 + 羚羊峡谷 + 马蹄湾 + 大峡谷都行，锡安 + 阿卡迪亚不行。行程页的“顺路一起玩”列出和已经选的任何一座连得上的公园（常一起玩的排前面，其余写开车几小时），Copilot 的 `plan_trip` 和 Intake（`catalog.one_trip`）也按这个判断 |
| `src/lib/custom-stops.ts`、`src/lib/travel.ts` 的 `registerTravelProxy`、`scripts/check-hikes.mjs` | 徒步和 AllTrails（10-23）：① 自动生成攻略挑景点时，徒步的热度看 AllTrails、不看 Google：按园内徒步的 AllTrails 评价数排名，分量和别的景点的 Google 名次一样，评分 4.5 以上加一点、4.2 以下减一点（`generate-trip.ts` 的 `trailRanks`。走步道的人在 AllTrails 上打卡，Google 上的评价很少：雾径 AllTrails 2.76 万条、园内徒步第一，Google 只有 320 条、园内排第 16）。别的景点看 Google；没对上 AllTrails 或对错了路线的徒步（10-28 起）不再拿 Google 补，按园内步道的中间名次算（`UNKNOWN_TRAIL_SHARE`，权重的一半），必去、当月最佳照样加分；偏远小步道专门绕路不值得的判断不变（只是换了热度来源）；② `npm run check:hikes`（加 `-- --md` 写报告到 `docs/archive/audit/<日期>/`）拿我们的距离、爬升、难度、停留和对上的 AllTrails 步道比，相差大的列出来人工看，距离差 3.5 倍以上或爬升差 4 倍以上的算“多半对错了路线”，写进 `alltrails-doubtful.generated.ts`，引擎不拿它们的 AllTrails 热度；③ 徒步页上网站没收录的 AllTrails 步道也能加进行程：资料存在行程的 `customStops` 里（分享、导入跟着走，字段不对的丢掉），排行程时当成徒步景点，停留按每小时 2 英里、每爬 1000 英尺多 1 小时、加 15 分钟估，车程借同一座公园里离它最近的已收录景点再补直线距离（绕路 1.35、每小时 35 公里）。名字只有英文，开放季节、许可证、同行适合度不知道，详情里写明。自动生成攻略、Copilot 换掉整个行程时这些步道不保留 |
| `src/lib/generate-trip.ts` | 自动生成攻略（节奏四档：悠闲、轻松、适中、紧凑，10-28 加了悠闲：每天的时间预算 5 小时、出门最多 7 小时、最长的徒步 3 小时、不排困难徒步，另外一天最多四站（`MAX_STOPS`，短的观景点光靠时间挡不住）；参数是拿真实行程对照（`npm run eval:routes`）定的：博主一天 3.3 站、站间开车 68 分钟，悠闲排出来 3.5 站、74 分钟）：可以几个顺路的公园一起排（比如盐湖城进出，先大提顿再黄石）。同一件事的两种去法（干龟的渡轮和水上飞机、羚羊峡谷水上部分的皮划艇和游船）在景点上写 `alternativeTo`，主选项能去就不排另一个。按月份去掉关闭和要抽签的景点（要订票的照排、提醒提前订），按必去、热度、当月最佳和节奏挑景点，路线从出发地排到回程地，再按车程和住宿偏好（不限 / 酒店 / 民宿）选每晚住处（车程最省的前三家再看前后两天会不会因此太满、赶不上班次）；太满的一天去掉最不重要的景点；偏远片区只为一两个不是必去的小景点专门绕路的（比如摩押几天里顺带去峡谷地的 Needles，为它们当天多开的车超过它们停留时间的 1.5 倍、至少 1 小时；一整天只去它们的也算，和直接开到当晚住处比，比如瓜达卢佩山最后一天专门绕去 Dog Canyon 再回埃尔帕索；住处最后定下来以后再查一遍）也去掉，攻略说明里写“离其他景点太远”；有空的天再补（先整趟重排，放不下再直接放进某一天试；只能在某几天去的（定了日期的满月徒步、山路通了才能去的）那几天都放不下，就把那天的一个景点挪去别的天再试；补的景点让那天多开的车不能超过它本身的停留，至少 30 分钟；回住处太晚按晚了多少分钟算；天黑以后才去的星空不算进每天的节奏上限，但超过 11 小时、回住处太晚照样算）。开回机场、城市的最后一天，回程超过 1 小时就不等日落；季节性山路上的景点排到了往年通车不到一半的日子、这几天里又有把握大的一天时（比如 6 月下旬去冰川），把这两天整天对调（每天的顺序和住处重新排，整趟多开的车不超过 1.5 小时）；对调完还剩的单个景点挪到把握大的那天，那天放不下就把那天的一个景点挪去别的天（比如冰川的隐湖观景点挪到走向阳大道的那天，雪松步道挪到同在西边的另一天），把握至少多两成、多开的车不超过它本身的停留才挪；赶不上班次、过了入场时间、日落和晚上的体验排到了别的时间（日落漫步赶不上日落也算）的也这样挪，挪了还不行的去掉、列为没时间。多公园的行程里，景点只在同一座公园的日子之间挪、补，整天对调也只在同一座公园的日子之间（往别的公园的日子挪只会白算，4 座公园 9 天的行程原来要算十几秒）；每天的日出日落、日期算一次存起来。只定了月份时，按每年公布的日期举行的导览（满月徒步、卢塞罗湖导览）不知道那个月哪天有，不自动排，特别活动里列了日期。定了日期时，看星空的景点排到了月亮很亮、日落后一两个小时还在天上的晚上，同一座公园别的晚上月亮小得多（月亮亮度 × 在天上的时间少 0.3 以上），就挪过去，同样不能变得更满、多开的车不超过它本身的停留。去掉景点以后第一天空了（北极之门 + 德纳里第一天排的 Anaktuvuk Pass 飞行排不开），就把第二天整天挪到第一天、空出来的一天留在住处，不让第二天从 Coldfoot 折回去看路上的景点。10-28 按行程质量评测和 VROOM 裁判查出的问题补了几步：每天的日出日落、钟点按当天第一站的公园和时区算（`sunFor(day, stop)`，网站和 Copilot 一样；原来按第一座公园，皇家岛 + 航海家差一小时，航海家的游船赶不上）；当天最后一站是看星空的，比平常晚 90 分钟以内回住处不算太晚（`NIGHT_LATE_GRACE`）；景点一个一个试着挪到同一座公园的别的天，整趟少开 20 分钟以上、最累的一天不变长、不变得更满、时间没排得更差才挪（`REGROUP_MIN`，大沼泽地三天少开 236 分钟；11-22 起也试把一整天的几个景点一起挪、住处不变只重排这两天，挪空了的那天换住处的车程照算，落基山 4 天少开 173 分钟、甘尼森黑峡谷少开 58 分钟）；只写了上午、只写了下午最好的排到另一半天，挪到同一座公园能排在对的半天的那天（那天放不下就换走一个没写时段的景点）；最后再查一遍太满的天（超出节奏上限 15 分钟以内不算）：一整天只有一个景点的（巴士、渡轮、小飞机）先和空着的前后一天、同一座公园的另一天对调，换不开、或者是几个景点的天去掉分数最低的（点名要去的不动） |
| `src/lib/generate-trip.ts` 的 `EnginePrefs`、`src/lib/copilot/contract.ts` 的 `TripPrefs`、`scripts/soft-check-lib.mjs`、`tests/trip-prefs.test.ts` | 软要求（11-22，多 agent 协作用，网站自己的表单不设）：Copilot 的规划 agent 从用户原话里读出来、放在 `TripRequest.prefs`。休息日（`plan-tool.ts` 先去掉这几天排，每天用自己的真实日期，排完把空的一天插回去、住前一晚的地方）；几点以后出门、几点前回、最后一天几点前到（`DayContext.notBefore` / `returnBy`，排时间线也照这个，行程页和 Copilot 一致）；每天开车上限（不算机场到住处、换公园这种怎样都得开的路，再给 45 分钟，`DRIVE_GRACE_MIN`）；每天 / 某天最多几站、徒步和单个活动的时长上限、避开危险标记、不坐班车（出发这几天要坐班车才能到的不排）、不去的片区；至少几次日出日落星空、几条徒步、一定要走的季节性山路（挑这个时段 / 这条路上分数最高的当必去）；一天最多几个片区、某天只待一个片区、哪几天去哪座公园（违反了按“太满”计分，另有一步把放错的景点挪到能放的那天，整趟更不满才挪，挪不开的去掉，有名的、点名要去的不去掉）。按用户要求没排的归 `skipped.prefs`；用户点名要去的抽签项目照排、加 `lottery` 提醒。`soft-check-lib.mjs` 是判分：排出来的行程有没有做到每条软要求，审查 agent 和评测（`copilot/eval/soft.py`）共用；手写“理想请求”时引擎能做到 soft-v1 的 32/34 条检查 |
| `src/lib/provenance.ts`、`src/components/plan/stop-sources.tsx`、`src/lib/staleness.ts`、`src/lib/freshness.ts`、`scripts/check-freshness.mjs`、`src/lib/audit-index.ts`、`scripts/build-audit-index.mjs`、`.github/workflows/data-freshness.yml` | 行程可信度（10-27，见 [TRUST.md](TRUST.md)）：行程里点开一站有“资料出处”，列出景点资料哪天逐条核对过（`audit-index.generated.ts`，按 `docs/archive/audit/` 里写到的景点 id 和公园文件名生成，`npm run data:audit-index`；和 AllTrails 对照、明星调研、评测报告不算核对，见 `NOT_AUDIT`）、公园官网（`PlannerPark.officialUrl`）、临时关闭、班车、班次、预约、停车场、山路、同行适合度的官方页面和核对日期、Google 评分快照的日期、车程是估算的；超过 183 天没核对、或者写的是去年时刻表的标“该重查了”（`staleness.ts`，不引用别的模块，浏览器里用）。`npm run check:freshness` 把手工整理的全部数据（`freshness.ts` 的 `datedFacts`）按同样的规则列出过期的（`--today` 可以假装是哪天），GitHub 每月 1 号跑一次、有过期的开 `data-freshness` issue；`tests/freshness.test.ts` 检查日期格式、不在将来、核对索引是最新的 |
| `scripts/real-routes-lib.mjs`、`scripts/eval-real-routes.mjs`、`tests/fixtures/real-routes/`、`tests/real-routes.test.ts` | 拿真人走过的行程评测排行程引擎（10-27，`npm run eval:routes`）：博主路线里按天排的和 NPS、Parks Canada 官方推荐的（`nps-itineraries.json`，`kind` 分整天行程、短线、任选的点），每条按同样的公园、天数、月份从第一座公园的定位点出发让引擎排一遍（`plan-tool.ts` 的 `planTrip`），比覆盖（有名的漏了哪些、为什么）、每天几站、站间开车；再把真人的行程按我们的规则排（`describeGivenTrip`），看有没有“去不了、赶不上”、真人去了我们却说关着的。报告写到 `docs/archive/audit/<日期>/real-routes-eval.md`；`tests/real-routes.test.ts` 按 `baseline.json` 当门禁 |
| `scripts/plan-quality-lib.mjs`、`scripts/eval-plan-quality.mjs`、`tests/plan-quality.test.ts`、`tests/fixtures/plan-quality/` | 照公开的旅行规划评测给引擎排的行程打分（10-28，`npm run eval:quality`）：110 条固定的请求（每座公园一条、加 40 条常一起玩的两座公园，月份、天数、节奏、同行的人轮着来，常用机场进出）。TravelPlanner（ICML 2024）式逐条检查：常识约束（景点不重复、在要去的公园、那天开着、时间排得开、每天不太满、每晚有住处、不排要抽签的）和用户的硬约束（天数、点名要去 / 不去、节奏、同行的人），算 micro / macro 通过率和最终通过率；TripCraft（ACL 2025）式连续分：时间（写了最佳时段的在那个时段、停车场早满的赶在停满前）、空间（同一天的景点用 `plan-tool.ts` 的 `dayInputs` 换遍所有顺序、按网站同样的规则排时间线，不多出“去不了、赶不上”、不丢日出日落的里面最少开多久，÷ 引擎排的）、顺序（片区挨着去、公园不来回跳）、同行的人。看星空那天晚回不算太晚。报告写到 `docs/archive/audit/<日期>/plan-quality.md`；`tests/plan-quality.test.ts` 按 `baseline.json` 当门禁 |
| `scripts/compare-planners-lib.mjs`、`scripts/compare-planners.mjs`、`copilot/eval/planners.py` | 排行程这条路的三组对照（11-22，GOALS P35）：从行程质量评测的 110 条请求里均匀挑 30 条，A 让模型只凭一句话排、B 再给它这几座公园的景点资料、C 交给行程引擎；模型写的景点名按中英文名对到景点库（对不上的、不在要去的公园的算错），三组都按“真人行程按我们的规则排”的 `describeGivenTrip` 排时间线、不排住处，用同一套规则数违规。模型那两组由 Python 调（录音、回放），成绩写进 `copilot/eval/RESULTS.md` |
| `scripts/referee-lib.mjs`、`scripts/eval-referee.mjs`、`scripts/vroom-referee.py` | 拿开源的车辆路径优化器 VROOM（pyvroom）当“分天”这一步的裁判（10-28，`npm run eval:referee`，要先 `python -m pip install pyvroom`）：同一组请求里两天以上的行程，景点、每晚住处不变，一天当一辆车（从前一晚住处出发、回当晚住处），车程矩阵用 planner 的 `lodgingLeg`、`estimatedLeg`；卡在日出日落星空的景点只能在那天的那个时段，入场时间照旧，有固定班次的留在原来那天，景点只放在同一座公园的日子里，每天不超过节奏的 `DAY_LIMIT`；每辆车放一个停留 0 分钟的“出发”任务，空着的一天也要算换住处那段路。VROOM 的排法再按网站的规则排时间线，多出“去不了、赶不上、太满”的、最累的一天比引擎长的分开算。pyvroom 在 Windows 上按 `uint32` 转矩阵会报 Incompatible buffer format，脚本里自己用 `dtype="I"` 建好矩阵。报告写到 `docs/archive/audit/<日期>/vroom-referee.md` |
| `src/lib/time-zone.ts`、`src/data/park-zones.ts`、`src/data/time-notes.ts`、`src/components/park/time-zone-block.tsx` | 时区：景点的时区（`zoneOf`：景点写了 `timeZone` 用它，不然用公园的）、某天某时区比 UTC 快多少（`utcOffset`，补上艾伯塔、BC 2026 年的新规则）、当地时间比这天行程用的时间快多少（`zoneShift`）。排行程时别的时区的景点的开门、班次、停车场时间先换算到这天的时区，行程卡片上另写当地时间；`time-notes.ts` 是各公园时区的坑（按什么时间计时、手机在哪会跳时区），公园页的“时区”和行程里第一次去那座公园的那天显示 |
| `src/lib/copilot/`、`src/app/api/copilot/plan/`、`scripts/plan-trip.mjs`、`scripts/lookup.mjs`、`scripts/build-copilot-contracts.mjs`、`copilot/` | LLMOps 课程的 Copilot：`contract.ts` 是 Copilot 和行程引擎之间的契约（TripRequest / TripResult 的 JSON Schema 和一个只实现用到的关键字的校验器），`plan-tool.ts` 是 `plan_trip` 工具（调同一个 `generateTrip` 和时间线，不联网、固定 `referenceDate` 就能复现），`lookup-tool.ts` 是 Copilot 回答问题时用的查询工具（某天开没开、两地车程、按条件找景点，命令行 `npm run copilot:lookup`），`live.ts` 把 Copilot 读 NPS 公告提取的关闭清单变成生成攻略的 `live`（和行程页一样只管两周内出发的），`plan_trip` 的结果带着网站的 `trip`，行程页的对话框（`src/components/plan/copilot-chat.tsx`，11-27 照 ChatGPT 的交互改版，回复按 `src/lib/copilot/reply-blocks.ts` 拆成段落、列表、每天的路线排版；12-02 再改：对话跟着整页排、不再是能滚动的小框，回复里的每天排成一排卡片（`DayStrip`，点了跳到行程页那天，逐站时间收起来），往下翻到行程里底部出一条接着说的输入条（`showDock`，回复到了在上面出一张小卡片），经 `src/app/api/copilot/chat/` 中转到 `COPILOT_URL` 的 Copilot 服务，连不上就不显示）把它原样放进行程，`npm run copilot:contracts` 把 schema 和公园、机场目录写到 `copilot/contracts/` 给 Python 用；`copilot/` 是 Python 的 Copilot、评测和 Docker。详见 [COPILOT.md](COPILOT.md) |
| `src/app/[locale]/admin/`、`src/components/admin/admin-dashboard.tsx`、`src/components/admin/architecture-diagram.tsx`、`src/components/admin/system-diagrams.tsx`、`src/app/api/copilot/admin/`、`src/components/admin/tech-stack.tsx`、`src/components/admin/eval-report.tsx`、`src/data/eval-history.ts` | 11-22 加了“技术栈”、架构图的“多 agent 排行程”一张，和从后台点进去的“测试和评测”页（`/admin/evals`：测试分几层、多 agent 对照调度员、本机模型对照、门禁、历次评测；数据在 `eval-history.ts`，按 `copilot/eval/RESULTS.md` 整理，RESULTS.md 加了一轮就在那里补一条）。后台（`/zh-Hans/admin`，10-19；英文版 `/en/admin`，10-22 给老师看）：最上面是架构图，四张切换（11-20 仓库主人要的）：整体架构（浏览器、Vercel 上的网站和接口、Modal 上的 Copilot 和模型、Neon、仓库里的数据、外部接口、GitHub Actions 定时任务）、一句话怎么走（原来的模型调用架构图：经过哪几步、哪几步调模型、多 agent 的规划 → 引擎 → 判分 → 审查最多 3 轮和 search agent ⇄ 查询工具，每一步最多几轮、等多久、限流（12-03 加的，数字对着代码里的常量，改了常量要跟着改图）、聊天和读公告各按什么顺序换模型、排行程不用模型；设计的顺序固定画，服务报的实际顺序不一样时另写一行）、search agent 的一圈（模型说查什么 → 代码核对 → 查询工具和资料 → 看结果再查或回答 → 检查回答，没过时怎么退）、开发到上线（PR 的检查、合并以后 Vercel 和 Modal staging 自动部署、打 tag 发版到 Modal 正式、预览配预览正式配正式、怎么回滚）；Copilot 跑得怎么样——服务开没开、按顺序用的几个模型、提示词版本；对话轮数、排出行程的比例、出错、耗时、模型调用和花费；每天的柱状图（排出 / 追问 / 出错，上面写花费）；按模型的调用、换来的、出错、token、花费；按版本的质量（和 `stats` 一样）；本机关闭清单的日期和条数、GitHub 上每晚读公告最近几次的结果和还开着的 `nps-alerts` issue；最近 30 轮对话（11-13 起，回答了问题的那一轮在备注里写怎么找的资料、找了多久，退回关键词的写原因，`monitor.retrieval_of`；11-19 起也写这一轮是模型自己查、自己查退回了找一次就答，还是找一次就答，`monitor.qa_mode_of`）。数据经 `/api/copilot/admin` 从 Copilot 的 `/health`、`/stats` 和 GitHub 接口（不登录，5 分钟查一次）取，标签页看得见时每 30 秒刷新（切到别的标签页、最小化就停，切回来马上补一次：Modal 上的 Copilot 5 分钟没人请求才关机，忘了关的后台页面会让它一直开着、一直扣额度，11-05）。不放进导航、不让搜索引擎收录；中英两套字写在组件里（不进网站的翻译表，繁体页面显示简体，用户原话、issue 标题照原样）；线上和本机给的一样（10-29 仓库主人定的；以前部署到公网又没设 `SITE_PASSWORD` 时整个返回 404）；本机的计费总账线上读不到，靠 `copilot/nps_copilot/publish.py` 推到 `data/alerts-live` 的 `usage-local.json`（每台机器一份），后台和本机服务的、每晚的加起来，同一台机器不重复算；GitHub 接口被限流（Vercel 的出口 IP 共用，不登录每小时 60 次）时只是没有 runs、issues，计费照样从 raw 文件读 |
| `src/lib/moon.ts` | 月亮：月相（按距上一次新月的天数）和某个晚上几点升起、落下（低精度月球历表，升落时间差几分钟）。行程里看星空的景点下面说这晚月亮碍不碍事（很细、已经落下、半夜才升起都算不碍事，亮了一半以上还在天上用警告色）；攻略说明的“看星空”按月亮说暗夜公园哪几晚适合看星空，园里看星空的景点可以一键加进行程；自动生成攻略按月亮挑看星空的晚上 |
| `src/lib/trip-store.ts` | 行程（含每晚住处）存在浏览器 localStorage，自用阶段不需要账号 |
| `src/lib/auth/`、`src/lib/cloud/store.ts`、`src/app/[locale]/account/`、`src/app/api/auth/`、`src/app/api/me/`、`src/components/plan/cloud-sync.tsx` | 账号（Huiling 的 #88，11-05 线上打开）：Neon Auth 注册登录（`/account`）；登录以后行程（`user_trips`，带修订号，晚到的旧请求盖不掉新的）和 Copilot 对话（`chat_threads`）存进 Neon 的 Postgres，换设备登录接着用；没配 `NEON_AUTH_BASE_URL` / `DATABASE_URL` 时这些接口返回 401 / 503，网站照旧只存在浏览器里。云端的行程替换本机的之前，本机那份先存进 localStorage 的 `nps-trip-before-sync` |
| `src/lib/trip-share.ts`、`src/components/plan/trip-share.tsx` | 电脑和手机之间传行程：整个行程压缩（fflate）后放在链接的 `#trip=` 里，附二维码，打开链接先问要不要换掉现在的行程；也能导出、导入 JSON 文件 |
| `src/components/plan/today-panel.tsx`、`src/lib/use-now.ts` | “今天”模式：出发后打开行程页，最上面是今天的下一站、按现在的时间推算的到达时间、日落倒计时、导航链接；到了点“到了”（记下到达时间，按停够了再走推算后面），走的时候点“走了”（这一站完成） |
| `src/lib/personal-pace.ts` | 个人配速：两次打卡之间就是实际停留，和估算比出倍数（开车也一样：前一站“走了”到下一站“到了”是实际开过去的时间，和估算车程比，估算 15 分钟以上的段至少 3 段才算，坐班车的、多出 2.5 倍以上的（中间去吃饭、加油）不算，限制在 0.7–1.6 倍，按 `DayContext.drive` 乘到还没开的路上）；徒步至少 2 站、其他景点至少 3 站才算，各取中位数（忘了点“走了”这种偶尔的离谱数字影响不大），限制在 0.6–1.8 倍，和 1 差不到 0.1 不调整。还没去的景点按这个倍数算停留（行程卡片上附原估算），重排、“今天”的推算都用它；“今天”面板里可以改回原来的估算（存在出行设置的 `usePace`） |
| `src/lib/offline-maps.ts`、`src/components/plan/offline-maps.tsx` | 出发前下载离线地图：按每天去的范围算出要下载的地图瓦片和景点照片，交给 service worker 存进单独的缓存（不会被自动清理）。`tilesAlongPath` 也给路线讲解用：沿这一天的路线按跟车镜头的缩放取瓦片，提前下载 |
| `src/lib/geocode.ts`、`src/lib/osrm-client.ts` | 自定义住处：Photon 搜酒店 / 地址，OSRM 在浏览器里算到各景点的车程。OSRM 公共服务开高速偏慢 25–40%（拉斯维加斯到锡安平均才 45 英里/时），平均车速快的（主要走高速的）按比例缩短，山路、园区里的路不改 |
| `src/lib/nps.ts`、`src/lib/nlr.ts` | NPS 公告和门票、NLR 充电桩 |
| `src/app/api/` | 接口：`alerts`（行程里几个公园的 NPS 公告，带中文翻译）、`weather`（Open-Meteo 16 天预报 + NWS 预警）、`prices/flights`（机票价格）、`prices/gas`（各州油价）、`services/[park]` 和 `gallery/[park]`（构建时生成的静态 JSON） |
| `src/lib/alert-match.ts`、`src/lib/alerts-live.ts`、`src/lib/weather.ts` | 公告按景点英文名 / 片区对到行程景点（关闭类只看标题）；两周内出发的自动生成攻略再按每晚模型读公告的关闭清单（`data/alerts-live` 分支，见 [COPILOT.md](COPILOT.md)）去掉起止日期碰不到的、补上模型和规则都认的；公告说的是现在的情况，只对到今天起 30 天内的日子，更远的行程只在实时公告里列出来；天气预报和预警 |
| `src/lib/prices/` | 价格数据源一层：`serpapi.ts`（配了 key 用）、`google-flights.ts`（自用低频抓取，缓存 6 小时）、`google-tfs.ts`（Google Flights 链接参数）、`links.ts`（Kayak / Expedia 比价链接）、`car-rates.ts`（Kayak 租车参考价快照）、`fuel.ts`（AAA 各州油价快照，加拿大两省用 finder.com 的省均价换算）、`gas.ts`（AAA 实时油价，12 小时读一次，读不到用快照） |
| `src/lib/translate.ts`、`src/lib/alert-translate.ts` | NPS 公告翻成中文：DeepL（配了 key）→ MyMemory（免费）→ Google 网页翻译（仅自用），译文统一整理空格（`tidyChinese`：汉字和英文、数字之间补空格，去掉括号里、全角标点旁边多出来的空格）；页面上中文和原文一起显示，注明是机器翻译 |
| `src/lib/self-use.ts` | 自用阶段的抓取开关（Google Flights 机票、AAA 油价、Google 网页翻译）：开发模式默认开，部署后设 `SELF_USE_SCRAPE=1` 才开 |
| `src/components/prices/` | 价格页：机票（可以一次比较某个公园附近的几个机场）、各机场租车参考价、公园所在各州的油价和油费 / 电费计算 |
| `src/components/plan/` | 行程页（12-01 改版：整页深藏青、和首页一样；排好以后的顺序是 Copilot → 封面和每天的照片卡（`trip-overview.tsx`）→ 日期和工具条 → 每天的行程（开头一条照片横幅，`day-card.tsx` 的 `photos`；12-02 起时间线是一条这天颜色的竖线串起带编号的站点，每站一张小照片 `thumb`，开头一排数字：活动、开车、日出、日落）配右边钉住的地图（深色底图，`ParkMap` 的 `tone="dark"`；读到第几天地图就换到第几天，`planner.tsx` 里的 IntersectionObserver，只在宽屏）→ 补给、机票、预算、添加景点 → 要提前订的、攻略说明 → 重新生成攻略的表单；还没排行程时表单在最前面。照片按行程里的公园取 `/api/gallery/[park]`）：每天的卡片（天气、公告、班车、停车场、看星空那晚的月亮）、总览（这几天是某个公园一年里人最多的时候也提醒）、要提前订的（`trip-bookings.tsx`）、攻略说明（含暗夜公园的“看星空”）、补给、机票和租车、预算（`budget.ts` 计算）、打印和离线保存。穿衣和雨具（10-28，`clothing.ts` 判断、`weather-text.ts` 出字）：每天卡片的天气下面写“穿衣 · 雨具”，按这天的预报（16 天内）或往年同期：穿几层按最高气温分六档（30° 以上短袖短裤、22° 短袖带薄长袖、14° 长袖加薄外套、6° 毛衣抓绒加外套、−2° 羽绒服、更冷的厚羽绒加保暖内衣）；温差 12° 以上、或者要赶日出 / 晚上在外面而早晚不到 10°，多带一件外套；30° 以上戴帽子防晒。雨具：雷雨带雨衣、别撑伞；下雪穿防水的鞋；降水概率 60% 以上带伞（要徒步、风 40 公里 / 小时以上改带防水外套）；30% 以上带把折叠伞；往年同期按一个月里下雨的天数换算。路线动画旁边放这一天的天气卡片（电脑上在右上角；讲解版在手机上是顶上一条、字幕往下挪；平常版在手机上写进章节字幕），讲解版每天开头念天气和穿衣 |
| `src/data/creators.ts` | 博主同款路线：YouTube / B 站视频（中文、英语、日语、韩语、西语、法语、意语、德语博主）按文稿、简介或章节整理的路线、季节、对景点的评价和提醒，B 站的图文攻略（专栏，`format: "article"`）按原文整理；景点卡片上显示“博主怎么说”。按天排的路线一键排进行程时，中间没有收录景点的一天（开车赶路）留成空的一天，同一个景点只排在第一次去的那天 |
| `src/data/celebrities.ts`、`src/components/attractions/celebrity-shots.tsx` | 明星同款：明星在收录的公园里公开发过的照片，写明在哪拍的、照片里怎么拍的、怎么拍同款（站在哪、几点去、要不要预约）和安全提醒，链接原帖（没拿到就给本人主页）和报道。能对上景点的显示在景点卡片（行程里展开的景点详情只留拍法和链接），公园页另有“明星同款”一节列出这座公园的全部。照片不下载转存：有原帖的点“在这里看原帖”，用 Instagram 的官方嵌入显示（`src/components/media-embed.tsx`，点了才加载）；描述是我们自己写的 |
| `src/data/films.ts`、`src/data/film-spots.ts`、`src/components/attractions/film-shots.tsx`、`src/components/media-embed.tsx` | 电影、游戏、动画同款：电影、电视剧的取景地（51 处），游戏、动画照着公园做的场景（18 处，`kind` 是 game / animation / anime）。每条写明哪场戏、怎么拍同款、来源，配一张取景地实景照片（Commons）。`video` 是片方、发行方、开发商官方频道或 Movieclips 在 YouTube 上的这场戏（clip）或预告片（trailer），点了才用 youtube-nocookie 的嵌入播放；预告片按钮写“不一定拍到这里”。`MediaEmbed` 是 Instagram、YouTube 共用的点了才加载的嵌入 |
| `src/lib/seasons.ts`、`src/lib/season-score.ts` | 什么时候去（打分和分档在 `season-score.ts`，页面和 Copilot 的 `season_rank` 工具共用，11-13 从页面组件挪出来；`parkSeason` 可以传参考日期 `today`，不传按现在）：按月份整理每个公园能去的景点比例、去不了的必去景点、往年同期天气和特别活动，页面按出发日期打分；选了具体日期时，季节性山路通了就能去的景点按往年这几天里把握最大的一天算（和自动生成攻略一样），原因里写上往年通车的年数；人多不多（`src/lib/crowd.ts`）按这几天和这个公园最挤的月份比，分最挤、人多、人不算多、人少四档，只列出来、不算进分类 |
| `src/data/national-parks.ts` | 美国 64 座国家公园（名字就叫 National Park 的）：NPS 单位代码、中文名、所在州、设立日期、面积、对应的公园页（红杉 `sequ`、国王峡谷 `kica` 都对应 `seki`），按设立日期排，2026-10-21 起网站上全都有了；加拿大落基山 3 座的设立日期和面积；`pendingPark` 是国会通过、等总统签字的下一座（现在没有；奇里卡瓦 2026-10-20 签了） |
| `scripts/build-visits.mjs`、`src/data/visits.generated.ts`、`src/lib/visits.ts` | 游客人次：NPS 63 座国家公园 1979 年以来每年的人次（12 个月加起来，和 NPS 每年的新闻稿对得上），每个月平均每天多少人次（最近 3 年各月占全年的比例取平均、乘最近一年的总数；某年某个月的比例不到 3 年中位数的一半——政府停摆闭园、山火封路——不算），北瀑布另算旁边两个国家休闲区；加拿大按 Parks Canada 各财年的开放数据。`visitRanking` 排名，`parkVisits` 给公园页（seki 是两座加起来） |
| `src/app/[locale]/rankings/`、`src/components/rankings/` | 榜单页：63 座国家公园按人次（或面积）排、可以只看网站上有的，网站上有的公园用强调色；现有国家公园按设立时间累计的阶梯图和按年代的列表；媒体推荐、U.S. News 最佳国家公园；世界遗产（同一处遗产的几座公园合成一行）和暗夜公园 |
| `src/data/honors.ts` | 世界遗产、暗夜公园认证和媒体推荐（Lonely Planet Best in Travel、国家地理 Best of the World、TIME World's Greatest Places 2024 年以来的，U.S. News 只记收录了哪些、不记名次）：key 是 NPS 单位代码，加拿大用网站的公园代码；为什么选是我们自己的话，附原文链接 |
| `src/components/park/park-locator.tsx` | 公园概览的“在哪里”（10-22）：首页线描地图（`map.generated.ts`）拉近到这座公园，公园是砂岩红的大圆点，常用机场是方块（写开车几小时，4.5 小时以外的只在旁边列表里），开车一天能一起玩的公园是绿色小圆点（常一起玩的连虚线，`trip-parks.ts`）。机场不在线描地图的数据里，按这张图上离它最近的 8 座公园拟合局部的线性变换放上去；名字按公园 → 机场 → 顺路的公园 → 城市的顺序摆，右、左、上、下哪边不碰就放哪边，都碰就不写。旁边列出各机场开车多久、顺路的公园（点了去那座公园的页面） |
| `src/components/park/park-year.tsx` | 公园概览的“一年里什么时候去”（10-22）：12 个月一行，最适合的月份、往年同期最高最低气温（竖条从最低画到最高，35° 以上深红、8° 以下偏蓝）、能去的景点占几成、人多不多（四个点）、下雨下雪的天数、特别活动；数据和“什么时候去”页一样（`parkSeason`） |
| `src/app/[locale]/parks/[code]/hikes/`、`src/components/attractions/hikes-explorer.tsx`、`src/components/attractions/elevation-profile.tsx`、`src/lib/elevation.ts`、`src/data/alltrails.ts` | 公园页的“徒步”（10-22）：AllTrails 上这座公园最热门的步道，加上网站收录、榜单里没有的徒步（`src/lib/hike-rows.ts`，10-28；没有榜单的公园列所有带徒步数据的景点），地图画出步道（起点按难度上色），列表写来回多远、爬升、要走多久、难度、开放月份、许可证、带孩子老人行不行和危险，按热度 / 由短到长 / 由易到难排，按难度、长度、带孩子、老人筛。AllTrails：每座公园的“最佳步道”页（66 座逐个打开核对过的地址，园外名胜没有），单条步道是只搜 `alltrails.com/trail` 的 Google 搜索（不加引号，名字常和那边差一点）。评分、评价数、热度只来自 AllTrails（10-28）：没对上 AllTrails、或者对上的多半不是同一条路线的，不显示评分和名次，距离、爬升、环线按我们自己的数据，链接改成搜索（原来对错路线的会把别的路线的距离、爬升安在我们的景点上，比如 Tanque Verde 观景点步道显示成 8.5 公里、爬升 460 米）；景点卡片和行程里的景点详情给徒步加了 AllTrails 链接。海拔剖面和 GPX（10-28）：地图上画了路线的步道，列表里画一条海拔剖面（`elevation.generated.ts`，`npm run data:elevation`；高程模型约 30 米一格，先取前后 5 个点的中位数去掉崖壁上的尖刺、再按 2 米的阈值算爬升，这组参数拿 AllTrails 上 234 条长度差不多的步道定的：中位数 1.01 倍、平均差 25 米），往返的只画单程；鼠标、手指在剖面上移动时显示这里多高，地图上那条步道高亮、路线上挪一个小圆点（ParkMap 的 `cursorHandle`，直接改标记的位置，不重新渲染列表）。“下载 GPX”在浏览器里拼文件（路线 + 海拔，写明 OpenStreetMap 的 ODbL 授权），导进离线地图 App、运动手表 |
| `src/app/[locale]/parks/[code]/tesla/`、`src/components/park/tesla-explorer.tsx`、`scripts/build-tesla.mjs`、`src/data/tesla.generated.ts` | 公园页的“Tesla 充电”（10-26 仓库主人要的：Tesla 充电桩单独一页、有地图、参考多方面的消息）：超充站（Supercharger）和目的地充电（酒店、游客中心的交流慢充）。两个来源对着看：NLR 充电站数据（`ev_network` 是 Tesla / Tesla Destination，有桩数、功率、开放日期、最后核实日期、在建的预计日期；加拿大的也有，来自 NRCan）和 OpenStreetMap 上 brand / operator 写着 Tesla 的充电站（一次查完美国、加拿大的再按公园分，Overpass 查不到时只用 NLR、页面上写明）；同一个站（超充 500 米内、目的地充电 300 米内）合成一条，OSM 上一个站画成几个点的也并进去；只在 OSM 有的（可能新开、可能已经撤了）、两边超充桩数不一样的、NLR 超过一年没核实的，页面上标出来。Tesla 官网的地图拦自动访问（403，不绕过），supercharge.info（车主社区维护）没写数据的授权，所以都只给链接、不抓数据。超充按 OSRM 从公园定位点开过去的时间排（最多 30 个），每家推荐住宿开到最近的超充多久也算好了；目的地充电只要景点、推荐住宿附近 8 英里内的，就在哪家推荐住宿（只认名字是一家店的，小镇不算）、在哪个景点旁也写上。地图沿用 `ParkMap`：超充是砂岩红的点、上面写桩数，目的地充电是赭黄的小点，定位点和推荐住宿是叠加的小点；列表和地图联动，每个站有导航、社区记录的链接和“能用 / 坏了 / 找不到”打卡（和实时信息页的快充共用）。有季节性封闭山路的公园提醒车程按路网算、不知道冬天封路 |
| `src/components/park/park-profile.tsx`、`visits-section.tsx` | 公园页的“档案”（哪年设立、美国第几座、面积、最近一年的人次和排名、荣誉和推荐）和“人多不多”（每个月平均每天的人次、1979 年以来每年的人次、升为国家公园的那年，可以展开看每年的数字） |
| `public/sw.js`、`src/app/manifest.ts` | 离线：构建版注册 service worker，缓存看过的页面、脚本、接口数据和地图瓦片；可以装到手机主屏 |
| `src/components/map/park-map.tsx`、`sources.ts` | MapLibre 地图（12-02：`tone="dark"`（行程页）时底图按 `DARK_BASEMAP` 重新配色、藏掉道路名和单行线箭头（`DARK_HIDDEN`），地形阴影换成冷色；我们的路线、步道插在底图最后一条线和地名之间（底图的文字层和线是穿插着排的，插在第一个文字层前面会被后面的高速、铁路盖住），地形阴影、卫星图照旧在道路下面；地图快到屏幕里时等浏览器空闲再加载。鼠标停在行程页哪一站上存在 `planner.tsx` 的 `hoverStore`，只有地图订阅（原来是整页的 state，滚动时每滚过一站整页重画一遍）；鼠标停在公园页景点列表、行程页某一站上 250 毫秒，地图上那个点加一圈高亮，镜头不动（点不在画面里才平移过去，不拉近；10-22 仓库主人觉得往下翻列表时地图一下一下拉到几百米太晕），移开回到原来的位置；点景点名字（`selectedId`，再点一次用 `focusTick`）才飞过去、拉近到 12.5–14 级，周围的路和景点还在画面里；触屏不管，`hoverId`）：OpenFreeMap 底图 + 地形阴影 + 卫星图（美国用 USGS，加拿大用 EOX Sentinel-2）+ 3D 地形，都不需要 key。地图快滚到屏幕附近（上下 800 像素）才加载 maplibre-gl（1 MB），公园页一打开不再先下载、执行它。行程地图的路线动画（`route-tour.ts` 是不碰地图的几何计算）：第一次排出行程（自动生成攻略、Copilot 对话框）、Copilot 接着改了行程时自动播一次，改了只播变了的那几天（一天的景点、顺序或当晚住处变了算变了），手动拖拽调整不播；每天开头左下出一行章节字幕（大字“第 2 天”、日期、“6 个景点，开车 5 小时 25 分”，左边一条这天的颜色），镜头飞到这天的起点，别的天的景点和步道淡下去；再沿真实开车路线画（还没查到真实道路最多等 6 秒，再不来按直线），镜头跟着车走（10-20 仓库主人要的：倾斜着从车后上方看，车在画面中间偏下，转向车开的方向；按“离最近一站多远”放慢、加快（`slowness`、`paceCost`），进站前减速、镜头凑近，长途开高速时加速、镜头拉远（`followZoom`），从机场开进公园这种长途的一天也有 9 秒以上），线像彗星一样尾巴淡、车头浓，底下一层光晕；车头开到一站停一下，弹出带编号的“几点到 · 停多久”，地上泛开一圈，之前的牌子变淡；最后停在当晚住处，这天最后看日落、星空的画到最后天色暗下来；一天开完镜头拉回来看这一天的全程；最后一天画完拉远看全程，字幕换成“4 天，14 个景点，开车约 9 小时 40 分”。地图底边一条进度条；4 天的行程整段约 70 秒（`followMs`，一天 9–18 秒；超过 6 天的一天最多 12 秒）；系统设了“减少动画”的不跟车，整天一个视角（`drawMs`、`flyMs`）；可以暂停、跳过、点圆点跳到某一天，播完回到静态地图、右下角留“播放路线”；10-20 按 Anthropic 的 frontend-design 技能收过一遍（主角只留路线本身，去掉了四周压暗、车头呼吸、镜头转动和阴影卡片）；**讲解版**（控制条上的“讲解版（全屏）”，10-20 仓库主人要的：让不懂地图、不懂国家公园的人也能看懂）铺满全屏（浏览器支持的用真的全屏，iPhone 盖满窗口），开头讲怎么看这张地图（彩色的线、圆点、“住”），每天开头讲这一天，车到一站就停下、旁边出一张卡片（看点、怎么玩、什么时候、注意）并朗读，念完再走；卡片顶上是一扇照片窗：这一站的照片（Commons 和 NPS 的，最多 8 张）一张张轮流放，每张慢慢推近或平移（Ken Burns）、交叉淡入，上面一排细条是第几张，左下压着片名（“第 3 站 · 11:04 到 · 停 3 小时”和大号站名）；地图留在卡片外面，路线、车和这一站一直看得见（镜头往右让出卡片的宽度，手机上往上让）；每天开头的卡片放这一天各站的第一张当片头（`src/components/map/stop-montage.tsx` 的 `PhotoReel`，10-21 仓库主人要“让画面动起来”；先做成了全屏照片，仓库主人说看不到行程，改成照片窗；暂停、倍速跟着讲解走，减少动画时只淡入淡出）；长途的一段念一句“接下来开车约 2 小时，去……”，结尾总结、提醒要提前订的。讲解词全按网站的数据拼（`src/lib/narration.ts`：景点的看点和提示、停留、步道来回多远爬升多少、最佳时间、许可证、危险标注、这天几点到、停车场早满、临时关闭），不让模型现编；朗读优先用本机 Copilot 服务的 Kokoro 配音（`/api/copilot/tts`，见 [COPILOT.md](COPILOT.md)，像真人；一句一句取，先下载下一句），Copilot 没开、没装模型或者某一句取不到就用浏览器自带的语音合成（`src/lib/speech.ts`，不联网）；配乐是浏览器里现场合成的（`src/lib/score.ts`，Web Audio：长和弦铺底、低音、偶尔几个钟琴般的单音，长混响，不下载、不用别人的音乐），讲话时压低、每天开头抬一下，控制条上能单独关掉（记在这台设备上）；讲解版打开 3D 地形（夸张 1.3 倍）和带雾的天空，跟车压低到 58°，每天开头的话和到站讲解时镜头拉近、压到 66°，绕着这里慢慢转（每秒 3.5°，航拍的环绕镜头），讲完转回车开的方向接着跟；镜头每 0.25 秒沿视线查二十几个点的地形高度（`sightCap`，离车越近查得越密），有山高过视线就自动抬高、从上往下看，车和这一站不会被山挡住（10-21 仓库主人在优胜美地发现站牌被山脊挡住）（10-21 仓库主人要的配乐、3D 航拍和换配音），一句一句念、一句一句出字幕，没有声音或者关了声音就按阅读时间（中文每秒约 4.5 个字）只出字幕；电脑上卡片在左边、镜头给它让出位置，手机上卡片在下面、字幕在上面；按 Esc 退出全屏就停下。讲解版底部是自己的控制条（10-20 仓库主人要的“能拉进度条、调倍速”）：进度条按天上色，分成开头、每天开场、开车、各站讲解、一天的结尾、结尾几段（`tourTimeline`，每段的长短按一倍速下的画线时间和讲解词的阅读时间估，朗读实际快慢不一样，时间是大概的），拖动、点击时提示跳到哪（“第 2 天 · 第 3 站 · 冰川点”），开车的段跳到点的位置、其他的从这一段开头讲起（`seekTarget`）；上一段 / 下一段（键盘左右键）只停在开场、各站、结尾（`chapterStep`），空格暂停；倍速 0.75–2 倍（动画按自己的钟走，钟走得快慢就是倍速，朗读的 rate 也跟着变，记在这台设备上，平常自动播的那一段总是一倍速）。朗读优先挑听起来自然的声音（Edge 的 Natural、Chrome 的 Google 在线声音，`pickVoice`）。播放时底图蒙一层淡淡的纸色，路线、步道插在底图文字下面，地名不被压住；卫星图上景点名字改成白字、半透明深色描边（maplibre-cartography 技能的做法）；地图要在屏幕上（一半以上看得见）才自动播，系统设了“减少动画”的不自动播。流畅度（10-28 仓库主人说动画、进度条太卡以后整体优化，`npm run perf:tour` 用无窗口的 Chrome 测播放时每帧隔多久、主线程忙不忙，`--narrated` 讲解版、`--skip 6` 跳过开头、`--profile` 列出最占时间的函数和每次卡顿时在干什么）：① 一天的整条路线一次放进地图，每帧只换 `line-gradient`（`route-tour.ts` 的 `drawnGradient`；画到百分之几按墨卡托投影下的长度算，`lineFraction`，不然线头和车头在南北方向上错开），原来每帧把画到的那段线（几千个点）重新交给地图，地图要在后台重新切图、传回来、再上传显卡，线头还比车头晚一两帧；② 车头是一个 DOM 标记（`.tour-car`），每帧 `setLngLat`，跟着镜头一起动；③ 进度条、讲解版的进度条和圆点每帧只改 transform、clip-path（不改 width、left，浏览器不用每帧重新排版），时间文字、百分比变了才改；拖动、悬停时“跳到哪”的提示直接改样式，不经过 React（原来鼠标每动一下整个地图组件重新渲染一次）；④ 开始前预热：先把第一天的路线（渐变全透明）、开过的路线（淡到看不见）画出来一帧、别的天的景点先淡下去一次（`focusOn`：透明度从固定值换成按每个点算，也要另编一套显卡程序），等显卡程序编译完（讲解版还要等 3D 地形、天空，慢的电脑上一秒多）再开始讲、开始动；一帧最多算 64 毫秒（`MAX_FRAME_MS`），偶尔卡一下车不会跳出去一截；⑤ 讲解版高分屏上清晰度最多 1.5 倍（`NARRATED_PIXEL_RATIO`），底图的 3D 建筑（`building-3d`，14 级以上）先藏起来（国家公园里用处不大，第一次出现要编译、压在 3D 地形上画也费显卡），跟车压到 56°、环绕最多 62°（压得越低远处要画的瓦片越多）；⑥ 播放时行程页每 30 秒的时钟先停（`use-now.ts` 的 `holdClock`），播完马上补；时钟更新本身也放进 `startTransition`；⑦ 点、步道、开车路线、补给点的内容没变就不重新交给地图（`pointsKey`、`linesKey`）：行程页每次重新渲染都给新数组，鼠标在列表上扫过、每 30 秒的时钟原来都会让地图重新切一遍图；⑧ 配乐的混响（5.5 秒的冲激响应）点击以后再算，每 32 个采样算一次衰减；照片窗只在样式变了的时候才写。10-28 改成“一个钟说了算”（仓库主人要进度条像 YouTube 那样）：整段动画是一条时间线（`tourTimeline`），`state.position` 是播到第几毫秒，每帧钟往前走，再按“现在是第几毫秒”摆出画面（`locate` 找到第几段、进了多少；开车的段 `driveDistance` 算车开到哪；换了段才 `enter` 摆这一段的开头）。讲解词按每句的阅读时间排在这一段里（`slotStarts`），到点了念下一句，一句念得比估计的慢，钟在下一句开始前等它（像视频缓冲）。拖动进度条时画面跟着手走（一帧最多摆一次，不念），松手从那里接着播、从正在念的那一句念起（`sentenceAt`）；提示里写哪一段、几分几秒；J / L 前后 10 秒，进度条拿到焦点时左右键 5 秒。朗读快慢边念边量（`PACE_KEY`，浏览器自带的中文声音大约是阅读时间的 1.2–1.4 倍），差一成以上就按量到的重排时间线，记在这台设备上。地图来不及加载（10-28 仓库主人：车开过去了地图还没出来）：每天开始前沿路线提前下载跟车要用的瓦片（`tilesAlongPath`，同时 6 个请求，浏览器缓存下来）；长途时镜头拉远（`followZoom` 9.6–12.4 级）；讲解版的 3D 地形用 512 像素的地形源（`tour-dem`，同样的画面只下载四分之一）；播放时 `setSourceTileLodParams` 让镜头压低时远处少下载；底图（`openmaptiles`）或 3D 地形跟不上时车慢到三成等（每段开车最多为它慢 4 秒），控制条上写“地图加载中” |
| `src/app/globals.css` | 设计基调（11-21 改版第二批，照着 Wabunka 的观感）：两种底，默认是浅色（内页：白底墨字、米色 `paper-deep` 衬底，和 Wabunka 的列表、详情页一样），首页和展示的区块套 `.theme-dark`（深藏青 `#000815`），深色区块里夹浅色的一段套 `.theme-light`；两个类都在 `@layer base` 里，同一个元素上的 `bg-*`、`text-*` 照样生效。颜色名沿用原来的（`paper` 底、`ink` 字、`clay` 强调色、`pine` 绿），深色主题里同名变量换值、`clay` / `pine` 两组倒过来排，组件写法不用分两套；按钮和选中统一用 `gold`（金底）+ `on-gold`（深色字），最醒目的“请务必慎重考虑”用 `alert`（深红底白字）；线描地图州界、提醒黄、下雪蓝这些写在 SVG 里的颜色是 `map-state`、`caution`、`snow` 变量，跟着主题换；大图首屏底色 `night`、页脚炭灰 `coal`；打印时深色区块也换回浅色。字体：标题和正文都用衬线 Spectral + 思源宋体，导航、小标签用 Jost。`section-title`：金色衬线标题后面一条细金线（`src/components/site/section-title.tsx` 也是它）；`nav-line`：悬停时下面一条细线从左往右长出来。动起来的地方：首屏大图交叉淡入、放大一点慢慢往左平移（`animate-drift`）；照片下载好了才淡出来（`fade-img`，`commons-image.tsx` 加 `data-loaded`）；悬停时照片 0.7 秒慢慢放大一点；“往下看”一道细线往下流（`scroll-cue`）；首屏文字依次浮上来（`hero-rise`、`hero-fade`）；滚动渐显、换页整页淡入淡出（`src/components/site/page-transition.tsx`）、换页过渡（从首页大图、全部公园点进公园页时照片放大成首图，`ViewTransition` 的 `name` 是 `park-photo-公园代码`）。11-21 去掉了开场动画（Wabunka 打开就是首屏大图）。`mute` 的对比度按 WCAG AA（4.5:1）定；屏幕外的大区块和景点卡片用 `cv-auto`（content-visibility，`--cv-h` 是估计高度；只能估高度，写成 contain-intrinsic-size 会连宽度一起撑开）先不排版，中文字体每加载一片都要整页重排，手机上主线程能省下一大半 |
| `src/components/home/`、`src/app/[locale]/page.tsx`、`src/app/[locale]/parks/page.tsx` | 首页（11-21 按 Wabunka 首页的结构重排，深色）：首屏大图轮播（8 座最有代表性的公园，`hero.tsx`）正中是站名、一句话和白色搜索框（`hero-search.tsx`：打公园名列出公园，打一句话就带着 `?q=` 去行程页填进 Copilot）；五个入口格子；当月精选（横着滑的卡片，`rail.tsx`）；热门目的地（两张大图 + 一排小图，英文名横排、中文名竖排）；一句话排行程的三个示范（`spotlight.tsx`，“照这句话排”带着 `?q=` 去行程页）；按地区的照片拼贴（20 个片区铺满 6 列 4 行）；博主路线拼贴；米色的“资料从哪来”和“电影里的国家公园”（`film-reel.tsx`，取景地照片当封面，点了才加载 YouTube）；最后大图上两张白卡片（开始规划、继续行程，装到手机）。全部公园 `/parks`：按片区一段一段的照片卡片、园外名胜、线描地图（`src/data/map.generated.ts`：西部一张大图，下面是美国东部、阿拉斯加、夏威夷、美属维尔京群岛、美属萨摩亚几张小图（两块海外领地不在州界数据里，用 Natural Earth 1:10m 的国界数据，又扁又长，各占一整行），东部按范围自动画州界、有公园的州自动填底色；公园名放在圆点哪边写在 `west-map.tsx` 的 `LABEL_SIDE`，屏幕窄、名字挤在一起时按各景点 Google 评论数加起来的热门程度先后摆：尽量留在定好的一侧，放不下才换到完全不碰别的圆点和名字、离自己的圆点最近的一侧，还不行就只留圆点；英文名最先让；手机上压住冷门得多的公园的圆点，就让那个公园不显示，平板和电脑上每座公园的圆点都留着。见 `map-declutter.tsx`、`map-sides.ts`）；首页“按地区找”跳到这里的 `#region-片区` |
| `src/components/site/state-map.tsx`、`src/lib/us-map.ts`、`scripts/build-us-map.mjs` | 页头“公园”（12-09 起，原来按片区列出所有公园；12-10 仓库主人在下拉版和全屏版里选了全屏版）：点了打开一张铺满屏幕的美国地图，有国家公园的 30 个州和 2 块海外领地是砂色、能选，没有的留白；电脑上鼠标停在州上（停 0.12 秒才展开，已经展开时换州要停 0.28 秒，在卡片上不收起，移到海上、没有公园的州 0.35 秒后收起，点一下钉住、Esc 放开），州放大抬起，每座公园的圆点连一条金线到照片卡片（代表景点的 Commons 照片，500px，展开时才加载），卡片按方位围成一圈、互相推开、不压住州、不出屏幕；手机上（768 像素以下，手机菜单里的“按州找国家公园”打开同一张图）点一个州地图拉近到这个州，公园圆点编号（挨得太近的推开、拉一条细线），带编号的卡片在地图下面横着滑。悬停只认鼠标（`pointerType`），触屏靠点。加拿大落基山单独一个按钮。每座公园在哪几个州按 `national-parks.ts` 的 `statesZh`，园外名胜写在 `us-map.ts` 的 `SITE_STATES`；州界（`us-map.generated.ts`，四十多 KB）打开地图时才下载，投影参数（`us-map-pieces.generated.ts`）很小、服务端用来算圆点位置。`tests/us-map.test.ts` 检查每座美国的公园都对上了州、圆点在地图里 |
| `src/components/site/` | 页头（左边站名、紧跟着 5 项导航（公园、什么时候去、活动、灵感、榜单），右边账号、简繁、菜单和金色的“开始规划”（带行程里的景点数）；顶上是整屏大图的页面（首页、全部公园、公园概览、什么时候去、活动、灵感、榜单、价格）压在图上时透明白字；往下滚或者在别的页面，页头跟着下面那一段走：深色区块（`.theme-dark`，或者写了 `data-header-tone="dark"` 的大图页头、页脚）上是深色半透明，浅色的上面是白底墨字（11-21 仓库主人觉得深色首页上一条白页头太突兀；换页以后派 `site-header-recheck` 事件重新看一眼）；手机和平板用全屏菜单）、页脚（炭灰底，中间站名、一行页面链接，公园按片区分栏）、区块标题 `section-title.tsx`、滚动渐显、内页页头 `page-header.tsx`（照着 Wabunka 的目的地页：整屏宽的照片慢慢平移，左下是标题和说明；照片用 `header-photo.ts` 按景点 id 取；内页的版心最宽 1216px） |

## 以后做成微信小程序

小程序不是把网站“放上去”，而是微信里另一套运行环境（WXML / WXSS / JS，没有浏览器的 DOM），现在的 Next.js 网站不能直接变成小程序。有两条路：

1. **套壳（web-view 里嵌网页）**：改动最少，但限制很多。个人主体的小程序不能用 web-view，只有企业、组织主体可以；嵌的网页要配成“业务域名”，域名必须完成 ICP 备案，这意味着服务器要放在中国大陆（Vercel 不行）；网页在国内打开，还会碰到下面说的地图和照片问题。
2. **用 Taro 重写界面（推荐）**：[Taro](https://taro.zone) 可以用 React 写、编译成微信小程序。能直接搬过去的是纯数据和纯逻辑：`src/data/`（公园、景点、住宿、活动）、`src/lib/planner.ts`、`generate-trip.ts`、`seasons.ts`、预算计算等；要重写的是所有界面组件、地图、存储和网络请求。

走第 2 条路的步骤：

1. **注册小程序**（[mp.weixin.qq.com](https://mp.weixin.qq.com)）：选个人或企业主体。个人主体要中国大陆身份证实名的微信号；海外公司可以注册海外主体。
2. **小程序备案**：2023 年 9 月起，小程序上线前必须先在后台完成备案（个人要人脸核验）。
3. **选服务类目**：个人主体能选的类目有限，旅游类有些子类目要资质，以后台显示为准。
4. **开发**：
   - 地图：MapLibre 用不了，改用小程序自带的 `map` 组件（腾讯地图）。它的美国地图数据比较粗，徒步路线用 `polyline` 自己画。在国内展示地图要用有资质的图源，OpenFreeMap / OpenStreetMap 的瓦片不能直接用。
   - 数据：主包最多 2MB、全部分包加起来约 20MB。车程表、步道、补给点这些大数据要放到云存储，按需下载。
   - 存储：行程从 localStorage 改成 `wx.setStorage`；离线靠小程序自己的缓存，不需要 service worker。
   - 照片：Wikimedia Commons 在中国大陆打不开，要转存到自己的云存储或 CDN，并保留作者和授权署名。
   - 外链：小程序里不能直接打开 YouTube、B 站这些外部网页，博主视频改成“复制链接”。
5. **后端**：NPS 公告、天气、价格这些接口，放到[微信云开发](https://developers.weixin.qq.com/miniprogram/dev/wxcloud/basis/getting-started.html)的云函数或云托管里（小程序只能请求后台配置过、而且备案过的域名，用云开发可以省掉自己备案域名这一步）。云开发按套餐收费。
6. **提交审核、发布**：用微信开发者工具上传代码，在后台提交审核，通过后发布。

工作量上，界面基本要重写，接近再做一遍现在网站的前端。建议自用阶段先用网页版（添加到主屏幕、离线可用）；真要给国内用户用时再做小程序，并先把排行程的逻辑整理成一个独立的包，让网站和小程序共用。

## 数据脚本

新增或修改景点、推荐住宿后，重新生成对应的数据（都是 `src/data/attractions/*.generated.ts`）：

```bash
npm run data:gallery     # 每个景点从 Wikimedia Commons 挑最多 6 张照片（photoFile 排第一），查缩略图、作者、授权
npm run data:gallery-nps # 补 NPS 官方的公有领域照片（places 每个地点的照片、公园相册里标了 Public domain 的），按名字和距离对到景点，每个最多 4 张；PARKS=maca,cong 指定公园，要 DATA_GOV_API_KEY
npm run data:travel      # 用 OSRM 按道路算各景点、住宿之间的车程；相邻公园（nearby）另算跨园直达的车程
npm run data:trails      # 按 trail 途经点，用 Valhalla 沿 OpenStreetMap 步道生成徒步路线（UPDATE=whsa,cave 只重算这几个公园，没算出来的保留原来的）
npm run data:elevation   # 步道的海拔剖面：沿着上面画好的路线等距离取点（最多 160 个），Valhalla /height 给海拔，算爬升（UPDATE=zion 只重取这几条，UPDATE=none 不联网、只按现在的算法重算爬升；ONLY= 只看不写），打印和资料里的爬升差得多的
npm run data:map         # 首页线描地图：Natural Earth 州界、加拿大省界按 Albers 投影成 SVG，公园和城市位置一起算好
npm run data:us-map      # 页头“公园”的全屏美国地图：50 个州、华盛顿特区和两块海外领地的州界（Natural Earth），每一块的投影参数另存一个小文件；公园的圆点在网站里现算，加了公园不用重跑
npm run data:asian       # 亚洲超市补漏：Overture Maps 的地点数据（要 Python 和 duckdb：pip install duckdb），写到 scripts/data/asian-groceries.json
npm run data:services    # 补给点：OSM 的加油站、超市、亚洲超市和餐厅 + NLR 快充，再合并上面 Overture 的亚洲超市（ONLY=grte,zion 只查几个公园，SKIP_OSM=1 只补快充，再加 SKIP_NLR=1 就只重新合并亚洲超市、不联网）
npm run data:tesla       # Tesla 充电：NLR 的超充、目的地充电和 OSM 上标了 Tesla 的充电站对着看、合并，再用 OSRM 算从定位点、推荐住宿开到超充多久（ONLY=zion,banf 只查几个公园）
npm run data:climate     # 往年同期天气：Open-Meteo 历史数据 2016–2025 年按月平均，每个片区取离平均位置最近的景点（坐飞机、坐船去的体验按目的地，不按几十公里外的出发点）
npm run data:fees        # 门票：NPS API feespasses（只查 NPS 管的公园，加拿大和园外名胜手写在 fees-manual.ts）
npm run data:perdiem     # 住宿和餐饮参考：GSA Per Diem（按住宿所在的县），阿拉斯加和加拿大不在范围内
npm run roads:events     # NPS 道路事件（WZDx）抓一次，写 copilot/data/alerts/road-events-latest.json（每晚的 workflow 也抓、发到 data/alerts-live）
npm run roads:sync       # 每晚记下的每条山路哪天封、哪天通 → scripts/data/road-observed.json，下一步 data:roads 并进往年数据
npm run data:roads       # 季节性山路的历年开通、关闭日期：NPS（优胜美地、冰川）和 WSDOT 的历年表，今年的日期先补进脚本里的 FIXES；没有现成历年表、逐年整理的路在 scripts/data/roads-manual.json（附来源）
```

`data:travel` 也会算各机场到公园定位点的车程（机票和租车里比较附近机场用）。

```bash
npm run data:film-photos # 电影同款的取景地照片：films.ts 里每条的 photoFile（Commons 文件名）查缩略图、作者、授权，只收 CC BY / BY-SA / CC0 / 公有领域
npm run check:hikes      # 徒步数据和 AllTrails 对照：相差大的列出来人工看，生成引擎用的“多半对错”名单（-- --md 另写报告）
npm run data:visits      # 游客人次：NPS 的 IRMA 统计接口（1979 年以来逐月，不用 key）和 Parks Canada 各财年的开放数据；每年二三月 NPS 公布上一年的数字以后跑一次
```

新增景点后，到 Google Maps 查它的评分和评论数，补进 `src/data/attractions/google.ts`（没有的话不参与热度排名）；徒步不用查，热度只看 AllTrails（`npm run data:alltrails`）。

照片是按名字搜索 + 景点附近带坐标的照片自动挑的，重新生成后最好人工看一遍（`EXCLUDE` 可以写景点 id，也可以写公园代码，对这座公园所有景点生效；挨着城镇的景点附近全是房子的，在 `TUNING` 里写 `geo: false`）。NPS 的照片按标题里的词（标牌、地图、画、老照片、监控相机……）和黑白照片自动去掉一批，剩下不合适的写进 `build-gallery-nps.mjs` 的 `EXCLUDE`（可以按网址里的一段）：不合适的文件名加进 `scripts/build-gallery.mjs` 的 `EXCLUDE`，搜不到好照片的景点在 `TUNING` 里补搜索词。只想看某几个景点的候选照片（不写文件）：`ONLY=yose-taft-point,seki-mist-falls npm run data:gallery`；只重挑新加的公园或改过的景点、其他照片不动：`UPDATE=grte,olym-lake-quinault npm run data:gallery`（公园代码或景点 id）。

README 里的截图用 `npm run docs:screenshots` 重新生成（`scripts/screenshots.mjs`）：用本机的 Chrome / Edge 打开开着的网站（默认 http://localhost:3000，`BASE=` 可换），现场用“自动生成攻略”排一个黄石 + 大提顿 5 天的行程，截首页、公园页、行程页、榜单和公园页的“人多不多”、什么时候去、博主路线、价格页和手机版，存到 `docs/screenshots/`，另外合成 GitHub 的社交预览图 `docs/social-preview.jpg`。`ONLY=home,plan` 只截其中几张。

`npm run dev` / `npm run build` 前会自动把 MapLibre 的 worker 文件复制到 `public/maplibre/`（v6 的 worker 是单独的 ES 模块，打包工具处理不了）。

## 目标用户

- 会中文的来美游客和在美华人：中国大陆、台湾、东南亚华人
- 以后扩展到日本、韩国（饮食口味、亚洲超市、自驾习惯相近）
- 内容用简体撰写，OpenCC 自动转繁体（台湾用语）；代码结构预留 ja / ko

## 当前阶段：自用优先

先做到自己出行真的会用，再给别人用。暂不做账号系统，不优先做 SEO。

## 路线图

### v1 基础功能：地图、景点、规划

- [x] 景点地图：美国全部 64 座国家公园（63 页）、加拿大落基山 3 座国家公园和 4 处园外名胜，共 987 个景点（优胜美地 33 个、黄石 29 个、落基山 24 个），地图和列表联动；坐标、出发点、徒步数据、开放季节、许可证。酒店不算景点（历史酒店放在住宿里）
- [x] 景点图集：每个景点最多 6 张 Wikimedia Commons 照片，卡片里切换，点开全屏看（左右键 / 滑动切换）
- [x] 中英文对照（地图标签、卡片），一键到 Google Maps 核对位置和评分
- [x] 334 条徒步路线按 OpenStreetMap 真实步道画出，标出步道口；行程地图显示真实开车路线，可以看全程（每天一种颜色）或某一天
- [x] 热度排名：按 Google Maps 评论数在每个公园内排名（2026-09-23 / 09-24 快照，之后新加的公园在加入当天补查），卡片上显示 Google 评分和评论数，默认按热度排序；2026-10-28 起步道只看 AllTrails 的评分和热度
- [x] 公园特色介绍，按园内片区分组
- [x] 行程规划：加入行程 → 设日期和天数 → 自动排好每天几点到哪、开车多久
- [x] 按当天日出日落安排日出 / 日落景点，提示季节性关闭、许可证、天黑还在徒步、安排太满
- [x] 手动调整（拖拽排序、换天、完成 / 跳过），按实际进度重排剩余行程
- [x] 住宿：每晚住哪（推荐园内酒店和门户小镇，或搜任意酒店 / 地址），车程从住处算起，一键按车程安排住宿
- [x] 自动生成攻略：只填公园（可以加上顺路的公园）、月份（或具体日期）、天数、从哪出发 / 回到哪（机场或任意地址）、节奏、住宿偏好，自动挑景点、排每天、定每晚住处（附备选和最近的民宿区、Airbnb 链接），列出这个月的特别活动、要提前预约的、不开放的景点（附原因）和没排进去的景点
- [x] 行程里点任何一个景点展开详情：照片、热度和 Google 评分、停留时间、徒步数据、开放情况、简介和实用提示；添加景点前也能先看详情
- [x] 特别活动和开放情况：公园页列出特别活动（月份、预约方式、2026 年情况），目前关闭和季节性开放的景点都写明原因、大概什么时候开、有什么替代
- [x] 导航：页头的“公园”菜单按片区列出所有公园（手机上是全屏菜单，标出当季）；公园页和行程页有吸顶的区块导航，行程页每天一项、滚动时高亮当前区块；公园页可以一键用这个公园生成攻略；长页面有“回到顶部”
- [x] 非居民附加费：标出同车有人持有效年卡（美国居民年卡、非居民年卡或本公园年卡）整车免收
- [x] 首页：开场动画、各公园全屏轮播、公园目录（悬停换图）、当季推荐、美国西部线描地图（阿拉斯加小图）；整站换成纸色底 + 衬线标题的杂志风格（11-20、11-21 改成照着 Wabunka 的观感，开场动画去掉，见 GOALS W78）
- [x] 实时信息：NPS 公告（附中文机器翻译，原文一起显示）、门票、周边充电桩（含可靠度标记）
- [x] 行程里的实时信息：NPS 公告对到具体景点（显示在那天那个景点下面）；16 天内按天的天气预报和 NWS 预警（高温、雷暴、下雪、严寒、大风），更远或只定了月份时显示往年同期
- [x] 补给：每晚住处附近的超市、加油站、快充、亚洲超市和餐厅，进每个公园前的最后补给；地图上可以叠加补给点
- [x] 机票和租车：按行程的进出机场和日期查机票（配了 SerpApi 用 SerpApi，否则自用低频抓取 Google Flights），比较附近机场（车程 + 价格），租车给参考价和 Kayak / Expedia 链接，异地还车提醒
- [x] 预算：门票（逐个买还是买年卡，含非居民附加费）、住宿和吃饭（GSA 标准）、油费 / 电费（按真实路线公里数）、租车、机票，合计和人均
- [x] 打印 / 存 PDF、离线保存（PWA，构建版可用）
- [x] 什么时候去：选出发日期或月份，所有公园分成最适合、可以去、不太合适，每座写明原因
- [x] 明星同款：明星在公园里公开发过的照片，标出拍摄地点、怎么拍同款，链接原帖和报道（2026-10-15 整理 12 条，10-16 逐条用公开 embed 页核对链接、扩到 19 条，补上英文名和“是谁”）
- [x] 电影同款：电影、电视剧在公园里的取景地，写明哪场戏、怎么拍同款（2026-10-15 整理 27 条，10-16 扩到 51 条，每条配 Commons 上的取景地实景照片）
- [x] 时区：同一天跨时区按当地时间换算，行程和公园页提醒各地按什么时间计时、手机可能跳时区（2026-10-16）
- [x] 博主同款路线：72 条 YouTube / B 站路线（涉及 31 座公园和名胜；中文博主 43 条，美国、日本、韩国、欧洲和拉美博主 29 条；B 站有 4 篇是图文），按公园和语言筛选，可以一键照着排行程；景点卡片上显示博主评价
- [x] 价格页：不排行程也能单独查机票（比较公园附近的几个机场）、各机场租车参考价、各州实时油价和油费计算；行程预算的油费也用实时油价
- [x] 行程发到手机：链接和二维码（整个行程压缩在链接里，不经过服务器），也能导出、导入文件
- [x] “今天”模式：出发后打开行程页先看到今天的下一站、按现在时间推算的到达时间、日落倒计时和导航，到了点一下按实际进度重排
- [x] 出发前下载离线地图：按每天去的范围下载地图和景点照片，没信号也能看
- [x] 要提前订的：按行程日期算出园内住宿、营地、许可证抽签、入园预约、船票和团各自哪天开订、还剩几天、错过了还有什么机会，导出 .ics 日历提醒；公园页列出这个公园所有要提前订的和开放规则
- [x] 班车算进时间：班车季私家车开不进去的路（锡安峡谷景观道、大峡谷 Hermit Road 和 Kaibab Rim、马里波萨巨杉林、红杉 Moro Rock 周末、班夫梦莲湖、Kennecott 私营接驳车），车程按开到换乘点 + 等车 + 坐车算，赶不上末班车提醒；公园页列出班车的季节和首末班
- [x] 更多公园：犹他东部的拱门、峡谷地、圆顶礁，约书亚树、落基山、冰川，阿拉斯加的基奈峡湾、兰格尔–圣伊莱亚斯；加拿大落基山的班夫、贾斯珀、幽鹤（门票按天收、加元，卫星图换成 Sentinel-2，首页地图加上加拿大）；园外名胜羚羊峡谷、马蹄湾、纪念碑谷、波浪谷，和国家公园分开列，写明归谁管、怎么进；新墨西哥的白沙、卡尔斯巴德洞窟，科罗拉多的梅萨维德，亚利桑那的石化林（新加片区“亚利桑那 · 新墨西哥”，首页地图往南、往东扩到埃尔帕索）；科罗拉多的大沙丘、甘尼森黑峡谷（科罗拉多、俄勒冈、华盛顿三州的国家公园都齐了）；夏威夷的夏威夷火山、哈莱阿卡拉（新片区“夏威夷”，首页地图左下角加夏威夷小图），阿拉斯加的冰川湾、卡特迈、克拉克湖、北极之门、科伯克谷（阿拉斯加 8 座国家公园都齐了，小图改成整个阿拉斯加）；加州中部的尖峰石阵、内华达的大盆地、图森的巨人柱、得州西部的瓜达卢佩山和大弯，南北达科他的恶地、风洞、西奥多·罗斯福（新片区“大平原 · 南北达科他”，首页地图往东扩到达科他、往南扩到大弯；西部 11 州的国家公园都齐了）；东部的大烟山、仙纳度、新河峡谷（新片区“阿巴拉契亚山”）、阿卡迪亚（“新英格兰 · 缅因”）、大沼泽地、比斯坎、干龟（“南佛罗里达”），首页地图下面加了一张美国东部图；羚羊峡谷、马蹄湾补上从鲍威尔湖、科罗拉多河坐船划船进去的玩法；2026-10-21 补齐了美国剩下的 11 座国家公园：猛犸洞、康加里、温泉（新片区“美国南部”）、凯霍加谷、印第安纳沙丘、圣路易斯拱门、皇家岛、航海家（“五大湖 · 中西部”）、维尔京群岛、美属萨摩亚（首页各加一张小图）和 10-20 刚升格的奇里卡瓦，美国 64 座国家公园全都有了

### v2 差异化

- [x] 季节性山路：15 条冬天封闭的山路（11-21 加了国王峡谷 180 号公路）按近 20 年的开通、关闭日期算“往年这一天通没通车”，行程里对到具体哪天、自动生成攻略按日期挑，公园页画出历年通车时段
- [ ] 日期开放（其余）：营地、游客中心、更多支路的历年开关日期（NPS 实时 alerts 已经对到行程里）
- [x] 充电桩打卡：公园页和行程补给里的快充可以标能用 / 坏了 / 找不到，存在这台设备上（`src/lib/place-checks.ts`）
- [x] 山火烟雾：公园页显示当前 PM2.5（Open-Meteo / 哥白尼 CAMS）；行程里指数到 101 时写进“要注意”（`src/lib/air.ts`）
- [ ] 手机信号覆盖地图。现在只在公园页列出景点说明里写过信号不好的地方（`src/lib/signal-notes.ts`）
- [x] 亚洲补给补漏：OSM 的亚洲超市很不全，用 Overture Maps 的地点数据补（人工看过一遍，去掉标错的），各公园常用机场附近也各收最近的 5 家，行程页补给里有“落地后”
- [x] 根据实际打卡学习个人配速，自动调整后续时间估算：“今天”里到了、走了各点一下，徒步和其他景点分开学倍数
- [x] 车程也按实际打卡校准：OSRM 在园区里偏乐观，路边停车、堵车都没算；按“今天”里前后两站的打卡学开车倍数，后面的车程跟着调整

### v3 机票 / 租车

- 自用阶段：脚本低频抓取（如 fast-flights）+ 缓存；临时查询让 Claude 操作浏览器
- 公开后：换成付费或合作数据源（如 SerpApi、affiliate 接口）
- 价格数据源单独抽成一层，换源不影响上层

## 数据源

| 用途 | 来源 | Key |
|---|---|---|
| 公园信息、alerts、门票、things to do | NPS API（`developer.nps.gov`） | api.data.gov |
| 加拿大的公园、园外名胜 | Parks Canada、纳瓦霍部落公园（Navajo Nation Parks & Recreation）、BLM、佩吉市的官方页面：门票、班车、预约，手动整理（2026-09-28） | 不需要 |
| 充电桩（含 Tesla） | NLR Alternative Fuel Stations API（`developer.nlr.gov`；旧域名 `developer.nrel.gov` 已于 2026-05-29 停用） | api.data.gov |
| Tesla 充电页 | NLR（同上，只取 Tesla 和 Tesla Destination）和 OpenStreetMap（Overpass，ODbL，页面上署名）合并对照；Tesla 官网地图、supercharge.info 只放链接（一个拦自动访问，一个没写数据授权） | api.data.gov |
| 露营地、permit 设施信息 | Recreation.gov RIDB | 单独申请 |
| 天气预报、往年同期 | Open-Meteo（预报 16 天；历史 ERA5，CC BY 4.0） | 不需要 |
| 天气预警 | NWS（`api.weather.gov`） | 不需要 |
| 季节性山路历年开通、关闭日期 | NPS 历年表（优胜美地 Tioga Road、冰川点路；冰川 Logan Pass；拉森公园公路、落基山 Trail Ridge Road 1980 年起，Old Fall River Road 1985 年起；火山口湖环湖路、北入口路 2004–2023 年）、WSDOT 山口历年表（Chinook、Cayuse、North Cascades Highway）；最近几年按官方新闻稿和当地新闻补。雷尼尔山 Sunrise Road、Stevens Canyon Road 没有官方历年表，按 NPS 新闻稿、路况页的历次存档（Wayback Machine，每版都写着更新日期）和当地报纸逐年整理（2008 年起） | 不需要 |
| 空气质量 / 山火烟雾 | Open-Meteo 空气质量（哥白尼 CAMS，PM2.5）。美国官方当前数值是 AirNow，没接 | 不需要 |
| 油价 | AAA 各州均价（自用阶段 12 小时读一次 AAA 页面，读不到用 2026-09-26 快照）；加拿大两省用 finder.com 2026-09-22 的省均价快照；以后可换 EIA API | 不需要 |
| 公告翻译 | DeepL API Free（每月 50 万字符）；没配就用 MyMemory（免费，匿名每天约 5,000 字符），自用阶段再退到 Google 网页翻译 | DeepL 可选 |
| 机票 | 自用阶段低频抓取 Google Flights 结果页；配了 key 用 SerpApi | SerpApi 可选 |
| 租车 | Kayak 各机场参考价（2026-09-26 手动快照，新加公园的机场 09-28、09-29、10-02）+ 比价链接 | 不需要 |
| 博主路线 | YouTube / B 站公开视频的文稿、简介、章节，B 站的图文攻略（专栏）；B 站视频的字幕要登录，改成只下载音频、在本机用语音识别转文字（转述 + 链接；外语视频翻译后转述） | 不需要 |
| 明星同款 | 明星本人在 Instagram 等平台公开发的帖子（不登录；页面上用 Instagram 官方嵌入显示，不转存）和韩国、日本、香港、美国的娱乐新闻报道 | 不需要 |
| 电影、游戏、动画的片段和预告片 | 片方、发行方、开发商的 YouTube 官方频道和 Movieclips（用 oEmbed 核对能嵌入），页面上用 youtube-nocookie 嵌入、点了才加载 | 不需要 |
| 餐饮、住宿成本基准 | GSA Per Diem API | api.data.gov |
| 景点坐标、加油站、亚洲超市等 POI | OpenStreetMap（Overpass） | 不需要 |
| 亚洲超市补漏 | Overture Maps places（AWS 上的公开 GeoParquet，duckdb 按范围读；CDLA Permissive 2.0，页面上注明来源） | 不需要 |
| Copilot 认各地中文叫法 | 维基数据（机场 IATA 代码 → 服务的城市）和中文维基各地区标题（varianttitles）、重定向（CC BY-SA 4.0），`python copilot/scripts/regional_names.py` 生成 `copilot/nps_copilot/data/regional_names.json` | 不需要 |
| 景点照片 | Wikimedia Commons（按授权署名）；NPS 官方照片（NPS API 的 places 和 multimedia/galleries，只收署名 NPS 或标了 Public domain 的，美国政府作品、公有领域，2026-10-21 起） | NPS 的要 api.data.gov |
| 车程 | OSRM 公共服务（景点和推荐住宿预先生成车程表；自定义住处在浏览器里实时查） | 不需要 |
| 搜索酒店 / 地址 | Photon（基于 OpenStreetMap） | 不需要 |
| 徒步路线 | Valhalla 公共服务（FOSSGIS），OpenStreetMap 步道 | 不需要 |
| 热度、评分 | Google Maps 评分和评论数（自用阶段在浏览器里手动快照）；公开后换 Google Places API | 公开后需要 Google Cloud |
| 地图底图 / 地形 / 卫星 | OpenFreeMap、AWS Terrain Tiles、USGS The National Map（美国）、EOX Sentinel-2 cloudless（加拿大） | 不需要 |
| 首页线描地图 | Natural Earth 州界、省界（公共领域） | 不需要 |
| 字体 | Google Fonts（Spectral、Jost、思源宋体），next/font 构建时下载、自托管 | 不需要 |
| 游客人次 | NPS Visitor Use Statistics（`irmaservices.nps.gov/v3/rest/stats`，美国政府数据）；Parks Canada attendance（open.canada.ca，Open Government Licence – Canada，按财年） | 不需要 |
| 停车场几点停满 | 各公园 NPS 官网的 traffic、parking、plan your visit 页面（2026-10-03 整理，见 `src/data/parking.ts`） | 不需要 |
| 世界遗产、暗夜公园 | 联合国教科文组织世界遗产中心（whc.unesco.org，2026 年 9–10 月打不开，按 Wayback 存档核对）、DarkSky International 的地点页、加拿大皇家天文学会（RASC）的暗夜保护区名单 | 不需要 |
| 媒体推荐 | Lonely Planet Best in Travel、国家地理 Best of the World、TIME World's Greatest Places、U.S. News Best National Parks in the USA 的公开页面（只记谁选了什么、链接原文，理由自己概括） | 不需要 |
| 国家公园设立日期、面积 | NPS 的 National Park System Areas Listed in Chronological Order 和 2023 年面积报告，经 Wikipedia「List of national parks of the United States」整理（2026-10-02） | 不需要 |

## 注意事项

- NPS API 只有"现在"的状态，季节性开放规律要自己整理历年数据；部分字段（如 trail 时长、Yosemite 路况）是空的
- NLR 充电桩数据里有"暂时不可用"和很久没确认的站，要做可靠度评分
- OSM 亚洲超市数据有误报（地名 Chinese Camp、China Peak 滑雪场）和漏报（优胜美地、红杉一带一家没有），用 Overture Maps 补：Overture 里大部分亚洲超市只标了 grocery_store，所以和 OSM 一样按店名认（规则在 `scripts/asian-names.mjs`，两边共用）；Overture 标成亚洲超市的里面也混着餐厅、咖啡馆、加油站小店、坐标放错的日本 7-Eleven，按名字排除或者写进 `build-asian-groceries.py` 的 EXCLUDE。Overture 的品牌字段常常不准（拉斯维加斯的店标着 Winnipeg 分店的品牌），只给“地名 (街名)”这种只写分店名的店加品牌
- Google 评分和评论数目前是手动快照，不会自动更新。Google 条款不允许复制保存这些数据，自用可以；公开上线前要换成 Google Places API 实时查询（按字段计费，除 place_id 外不能长期缓存，要署名），或者去掉数字只留跳转链接
- 同一景点在 Google 上常分成景点、步道口、观景台几个条目，评论分散；快照取评论最多的条目。从观景台出发的步道（比如从日落点下去的纳瓦霍环线）评论容易记在观景台上，名次会偏低。游客中心和园外景点（比如 Jackson 镇广场）不参与排名
- 临时关闭（施工、山洪、山火、火山活动）写在 `src/data/closures.ts`，按日期：从哪天关、预计哪天重开（没公布就是 null），自动生成攻略出发这几天都关着就不排、列为去不了，只关其中几天的挪到开着的日子；行程页那天那个景点下面提醒，公园页“开放情况”列出来，“什么时候去”也算进去，出发前的表单里先列出这个月（这几天）去不了的热门景点。没公布重开时间的，核对后 90 天内当关着，再往后只提醒“可能还关着”；要修好几年的标 `longTerm`，一直当关着。2026-10-13 按 NPS 公告（alerts 接口的 Park Closure 类和各公园 Current Conditions 页面）、Parks Canada 公告逐个核对过（16 处）：
  - 当时已经重开、从数据里去掉的：优胜美地冰川点路（Dome Fire 封路）、奇尔努阿尔纳瀑布步道，锡安–卡梅尔山公路 Canyon Junction 到东门（9 月 30 日起不能穿行，10 月 13 日的公告里已经只剩大车限制）
  - 10 月 15 日再核对：奥林匹克 Mora Road（Rialto Beach）当天通车、北瀑布 Cascade River Road 从关门改成只有养护延误，都去掉了；冰川 Two Medicine 要修到 2027 年底以后，改成 `longTerm`
  - 10 月 16 日整理同行适合度时补的：大峡谷利潘点 6 月 22 日到 12 月 23 日翻修关闭；雷尼尔山去 Myrtle Falls 的一段路施工封闭（NPS 无障碍页面 2025 年 9 月的说明，今年还封不封没查到，只写在提示里）
  - 只封一部分、写在提示里的：布莱斯 Wall Street（纳瓦霍环线走 Two Bridges 那边）、黄石 West Thumb 一段木栈道、夏威夷火山硫磺岸的小桥、奥林匹克 Hoh 河桥 10 月 13–19 日夜间封路、优胜美地雾径到 Vernal Fall 顶 10 月底前只在周五到周日全天开放
  - 核对：`npm run check:closures`（`scripts/check-closures.mjs`）拿 NPS 最新公告和这份数据逐条对，列出公告里新出现的关闭、数据里还关着但公告里找不到的（可能已经重开，要去 Current Conditions 页面确认）、预计重开日子已经过了的；公告是一段英文、不写哪天重开，所以只列出来、不自动改数据。本机设了每天早上 9 点跑一次的定时任务（Claude 桌面版的“NPS Guide 每天核对临时封路”，只读、只报告）。重开了就把 reopen 改成重开那天（或整条删掉），checked 改成核对的日期
  - 实时公告：两周内出发的行程，自动生成攻略前读一次 NPS 公告（`closedByAlerts`：关闭类公告、标题写着关闭，不是夜间、部分关闭、延误这类，标题里有景点全名或者景点所在的片区才算），说关了的景点先不排，攻略说明和出发前的表单里写是哪条公告；再远的行程公告管不了（公告只说现在开没开）
- 特别活动的日期和价格是 2026 年 9 月 24 日查的（写在提示里），之后要复查：
  - 大峡谷 2026 年 8 月 29 日山洪：幻影牧场、North Kaibab、South Kaibab 的 Tip-Off 以下关闭，峡谷里没有饮用水，南缘园内酒店暂停过夜接待，预计感恩节前后恢复供水
  - 雷尼尔山 Sunrise 路因山火关闭（按季节性山路的当年日期算）；杰克逊湖水位低游船提前停航；德纳里巴士 2026 年只到 Mile 43
  - 长期：Carbon River / Mowich Lake 因 Fairfax 桥关闭而没收录、黄石 Biscuit Basin 2024 年水热爆炸后关闭、死亡谷 Darwin Falls 的砾石路冲毁（要从 190 号公路走进去）
  - 9 月 28 日新加的公园：贾斯珀 Maligne Canyon 和 Mount Edith Cavell 因山火损毁 2026 年全年关闭（Cavell 的边坡修复排到 2026 年秋到 2027 年春，没有重开日期）；冰川 Two Medicine 片区 2026 年 9 月起施工封路，预计到 2027 年底甚至 2028 年，2027 年夏天能不能进还不知道；冰川向阳大道一般 6 月下旬到 7 月中才全线通车，洛根山口一带的景点按 7–10 月算
- 冰川 2026 年进园不用预约；7 月 1 日到 9 月 7 日洛根山口私家车限停 3 小时，Logan Pass 班车改成凭票（Recreation.gov，每张 $1）。2027 年会不会继续还没公布，预约规则按 2026 年写
- 步道的爬升（`hike.gainFt`）是累计爬升（往返的写去程的、环线写一圈的）。NPS 很多页面写的是 Elevation Change（最高点和最低点的高差），不是累计爬升：一路上上下下的步道（拱门的岩鳍、峡谷地的光滑岩坡、尖峰石阵的崖壁）两个数差两三倍，NPS 也只给高差的，按我们的高程剖面（`npm run data:elevation`）或 AllTrails 写累计爬升，NPS 的高差写进核对记录（2026-10-28 的 [elevation-recheck.md](archive/audit/2026-10-28/elevation-recheck.md)）
- 同行适合度（`src/data/suitability/`）是 2026-10-16 逐个景点整理的：先按徒步数据生成草稿，再按各公园 NPS 无障碍页面（加拿大按 Parks Canada，园外名胜按导览公司和部落公园）、导览团和游船运营方写明的年龄下限、景点原来的提示逐个改。官方写明的才附 `source`（450 个）；没有官方页面的（纪念碑谷全部、班夫和幽鹤的无障碍页 404、很多路边观景点）是按路面、坡度和常识判断的。轮椅 `yes` 只给官方写明无障碍、或者路边停车在车上就能看的；老人 `no` 只给窄脊铁链、要过夜、爬升或距离远超一般水平的（15 个）。“请务必慎重考虑”（2026-10-18 仓库主人定的）：官方允许、但对婴儿或老人风险高、很累的照排，用最醒目的样式提醒——梅萨维德三个崖居导览（悬崖宫殿、阳台屋、长屋）写 `carrierUnder: 3`，3 岁以下由大人背在背带里能去（官方要求孩子能自己爬梯子、婴儿放进背带；长屋官方页面没写婴儿，按另两个算、提醒出发前问公园），3 岁到建议年龄之间的照旧不排；Iceline、伯吉斯页岩、Old Rag、圣米格尔岛从“不建议老人”改成量力而行加 `seniorsSerious`。`fitFor` 返回 `serious`，行程总览的“要注意”最前面、攻略说明、每天的景点下面、景点详情都用深红底提醒，Copilot 的结果里是 `familySerious`；风洞、大盆地等洞穴导览按 NPS 写的年龄；Laurel Falls 按整修前的路况
- 园外名胜不是国家公园：羚羊峡谷只能跟纳瓦霍授权的向导团进，波浪谷要抽签，马蹄湾的停车场归佩吉市；这些地方都不收国家公园年卡，门票写在 `src/data/fees-manual.ts`
- 时区（2026-10-16 整理，调研记录见 [archive/audit/2026-10-16/timezones.md](archive/audit/2026-10-16/timezones.md)）：每座公园的 `timeZone` 写在 `parks.ts`，另抄一份到 `src/data/park-zones.ts`（排行程的代码在浏览器里跑，不要把一百多 KB 的 `parks.ts` 打包进去；`tests/time-zone.test.ts` 检查两边一致）。园内有一块用别的时区的，在景点上写 `timeZone`：西奥多·罗斯福 North Unit 是 `America/Chicago`，罗布森山是 `America/Vancouver`。一天的时间线按当天第一站的时区写（`SunWindow.zone`），别的时区的景点写的 `hours`、班次、停车场时间都是当地时间，`planner.ts` 的 `localShifts` 先换算过来，行程卡片上另写当地时间。时区的坑（羚羊峡谷各家导览按亚利桑那时间、纪念碑谷按纳瓦霍时间、波浪谷抽签按犹他时间、瓜达卢佩山手机常显示中部时间……）写在 `src/data/time-notes.ts`，公园页的“时区”和行程里第一次去那座公园的那天显示。艾伯塔 2026 年 11 月 1 日起全年 UTC-6、BC 省 2026 年 3 月 8 日起全年 UTC-7，时区数据库 2026c 才有，Node 24 自带的 2025b 和很多浏览器还没有，`time-zone.ts` 的 `PERMANENT` 手动补上（`minutesOfDay` 也用它）；`moon.ts` 还是直接用 Intl，冬天班夫的月亮升落时间在旧数据下会差一小时。幽鹤所在的 Field：Golden 镇议会 9 月 22 日复议后决定全年 UTC-6（和艾伯塔一样），Field 本身没找到官方说法，按 `America/Edmonton` 算
- 白沙、卡尔斯巴德洞窟、梅萨维德、石化林是 2026-10-01 加的：
  - 白沙：2024 年 4 月 F-16 坠毁后沙丘大道第 3–5.5 英里是安全走廊（只能开车通过），木栈道 2026 年仍关闭；导弹试验时沙丘大道会封最多 3 小时，出发前一天查 NPS 的 Park Closures 页面；满月月光徒步、卢塞罗湖导览按 2026 年（卢塞罗湖到 2027 年 3 月）公布的日期收在 `tours.ts`，之后的年份等公布了再补
  - 卡尔斯巴德洞窟：进洞要 Recreation.gov 分时段预约（30 天前早上 8 点开放），坐电梯、走天然入口进洞都是 9:30–14:30；国王宫殿导览 2026 年只卖当天现场票，屠宰峡谷洞导览 2025 年起因人手停办（只收了到洞口的步道），胡桃峡谷沙漠景观道 2022 年洪水后关闭、预计 2027 财年修
  - 梅萨维德：悬崖宫殿、阳台屋、长屋只能跟护林员导览进（提前 14 天开订），班次按 Recreation.gov 的 2026 年时刻表；云杉树屋只能在观景台看；远景遗址群 2026 年 9 月 17 日起因修路关闭，重开时间未定
  - 石化林：每天 8:00–17:00（山地标准时间，不跟夏令时），17:00 关路；彩绘沙漠游客中心 2026 年施工关闭，咨询在彩绘沙漠旅馆
- 大沙丘、甘尼森黑峡谷是 2026-10-02 加的（加上已有的落基山、梅萨维德，科罗拉多的 4 座国家公园都齐了；俄勒冈、华盛顿的国家公园原来就全有）：
  - 大沙丘：梅达诺溪的春季涌浪按一般年份算 5–6 月，2026 年积雪接近历史最低，整个春天都没流到主停车场；Piñon Flats 营地 2026 年起改成提前 3 个月滚动预约；梅达诺山口路只许带低速四驱（4L）的高底盘车开过 Point of No Return，车程表按最近的铺装路算到那里。星形沙丘和 Hidden Dune 哪座最高 NPS 各页面说法不一，文案写“都约 225 米、北美最高的两座”；沙丘里没有正式步道，高沙丘、沙丘漫步按 OSM 上踩出来的小路画，星形沙丘没画
  - 甘尼森黑峡谷：2025 年 South Rim 山火后南缘营地 2026 年只开 25 个营位、托米奇下河路线关闭，崖缘步道一带过火；East Portal 路 2026 年 7 月 16 日到 9 月 4 日因泥石流封路、9 月 14–19 日又因暴雨预报临时封路。南缘观景路游客中心以西冬天不通车（按 4–11 月算）、北缘砂石路按 5–10 月、East Portal 按 4–10 月算；下河路线 5–10 月要预约荒野许可（4 月 1 日放 5–7 月、7 月 1 日放 8–10 月）。隔壁 Curecanti 的 Morrow Point 游船 2026 年官方页面都没提到，没收
- 夏威夷的夏威夷火山、哈莱阿卡拉，阿拉斯加的冰川湾、卡特迈、克拉克湖、北极之门、科伯克谷是 2026-10-04 加的（来源和现况按各公园官网、USGS、特许经营商整理，同一天查的）：
  - 只能坐小飞机、水上飞机或船去的体验，按“开车到出发点（机场、水上飞机基地、码头）+ 往返飞行 / 坐船 + 在那里的时间”算成一个景点：`start` 是开车能到的出发点，`durationMin` 含往返。住宿只收开车能到出发点的城镇，只能飞进去的 lodge、营地写在住宿建议和要提前订的里。gateway 也选开车能到的出发城镇（卡特迈、克拉克湖是 Homer），首页地图的圆点画在公园本身（`mapAt`）
  - 不通公路的两点（夏威夷和本土、两座夏威夷的岛、只能坐飞机去的 Gustavus 和 King Salmon）OSRM 算不出车程，车程表里是 null：排行程时按 12 小时算（`NO_ROAD_MIN`，会提示这一段太远、建议飞过去），以前按半小时算
  - 夏威夷火山：基拉韦厄山顶 2024 年 12 月 23 日起在 Halemaʻumaʻu 火山口里间歇喷发，到 2026 年 8 月 25 日 54 次，10 月初第 55 次还没开始（USGS WATCH / ORANGE），喷发时刮南风火山渣会落到 Uēkahuna 一带，公园会临时封路甚至闭园。Kīlauea 游客中心翻修到 2026 年底，服务在 Kilauea Military Camp 里的欢迎中心；Keanakākoʻi 一侧 10 月 1 日起因地震增多临时关闭；Hōlei 海蚀拱 2026 年 9 月 23–27 日之间塌了，景点改成路尽头的海崖；Punaluʻu 黑沙滩县政府的租约 8 月 29 日到期，厕所锁了、以后怎么管还没公布
  - 哈莱阿卡拉：凌晨 3–7 点进山顶区要日出预约（Recreation.gov，每车 $1，提前 60 天和 2 天早上 7 点放票）。山顶日出按“专门看日出的体验”排：只能是当天第一站，早上开车 2.5 小时以内都排（一般的日出观景点还是 1 小时以内），刚落地那天不排，排到别的时间的提醒、自动生成攻略挪到别的天。两个园区路上不通，Kīpahulu 要走哈纳公路（约 3 小时）；ʻOheʻo 水潭不能下水，Kīpahulu 的厕所和饮水站 2026 年 10 月在维修。Hosmer Grove、Kīpahulu 两个只有几个帐篷位、没有水的小营地没放进住宿（一键安排住宿会因为离得近选中它们），夏威夷火山的 Kulanaokuaiki 营地也一样
  - 冰川湾：从朱诺没有公路，常用机场只收 Gustavus；进湾的全天游船每天只有 7:15 一班（2026 年 5 月 22 日到 9 月 7 日），很多人是坐邮轮在湾里看一天，没法排进行程
  - 卡特迈：Brooks 瀑布、海岸看熊按 Homer Beluga 湖起飞的一日游算；万烟谷巴士每天 9:00 从 Brooks Camp 开，一日游赶不上，和 Dumpling 山一样标成要在 Brooks 过夜（Brooks Lodge 抽签）才能去，自动生成攻略不排。King Salmon、Kodiak 和公路网不通，不当成常用机场
  - 北极之门：开 Dalton 公路（费尔班克斯到 Coldfoot 约 6 小时，沿途景点都在园外，10 月下旬到次年 4 月上旬 BLM 不建议自驾，多数租车公司不许开）或者从 Coldfoot、费尔班克斯坐小飞机；2026 年 8 月 Arrigetch 有棕熊袭击营地，NPS 建议用硬质防熊桶
  - 科伯克谷：只能从 Kotzebue 坐小飞机进去；西部北极驯鹿群秋季渡河近年常拖到 10–11 月，文案不保证能看到
  - 阿拉斯加、夏威夷不在 GSA 住宿标准里（国防部的 OCONUS 标准页面拦自动下载，没收），预算按其他几晚平均估；新机场里 ITO、KOA、OGG、HOM 的租车参考价是 2026-10-15 补的（HOM 只有 SUV），GST、OTZ 在 Kayak 上查不到车；新景点还没查 Google 评分，公园内的热度排名空着
- 尖峰石阵、大盆地、巨人柱、瓜达卢佩山、大弯、恶地、风洞、西奥多·罗斯福是 2026-10-05 加的（来源和现况按各公园官网、Recreation.gov、特许经营商整理，同一天查的）：
  - 尖峰石阵：东西两侧园内不通车，分成两个片区；西门 7:30–20:00 只能白天进（写成 hours）；Bear Gulch 洞穴每年 5 月中到 7 月中因蝙蝠育幼关闭，只写在提示里（水库环线照样能走）；停车场按 NPS“春季周末 8 点前到”算 3–5 月的周末
  - 大盆地：Lehman Caves 换灯工程完成，2026 年 7 月 10 日起恢复全部导览，Recreation.gov 提前 30 天早上 7 点（太平洋时间）放票，另有当天的现场票；导览班次 1–5 月、5 月底到 7 月初两段是按 2026 年冬季、盛夏的场次估的；10 月 23 日 40 周年庆典当天导览免费。惠勒峰景观道上段一般 11 月 1 日前第一场大雪后关，按 6–10 月算（没找到历年开关日期，没收进 roads.ts）；Lexington Arch 的土路冲毁，要高底盘四驱
  - 巨人柱：东西两区隔着图森市区，gateway 放在市中心；西区 Bajada 环线 2026 年 9 月山洪后全段封路，没有重开日期，只写在提示里（和冰川点路一样，开放月份没改）；亚利桑那不实行夏令时（America/Phoenix）
  - 瓜达卢佩山：公园用山地时间，手机在山里常跳成中部时间；McKittrick 峡谷大门 8:00–17:00；红叶季（一般 10 月底到 11 月初）周末很挤；Pine Springs 步道口停车场按 NPS 说的“上午过半就满”算 10 点
  - 大弯：中部时间，比瓜达卢佩山、卡尔斯巴德洞窟早一小时；2026 年 10 月 1 日起 Cottonwood 到圣埃伦娜峡谷的铺装路、Hot Springs Road、Old Maverick Road 因山洪封着、没有重开日期，开车到不了圣埃伦娜峡谷和温泉，写在提示里；奇索斯盆地 2026 年 5 月起封闭两年重建的计划 4 月取消了，小屋照常营业、餐厅关闭；Boquillas 口岸只在周五到周一 9:00–16:00 开（字段没法按星期写，写在提示里），中国护照回美国要有有效的美国签证
  - 恶地：Notch 步道 2026 年 8 月 31 日起关闭修木梯，没有重开日期（openMonths: []）；White River 游客中心冬季关到 5 月下旬；2026 年 7 月获国际暗夜公园认证。民兵导弹遗址、拉什莫尔山是 NPS 的独立单位，挂在恶地、风洞下面当园外景点，查不到它们自己的公告
  - 风洞：电梯 2025 年 1 月修好，2026 年导览正常；天然入口导览每年 10 月 1 日起冬季停；导览票约一半在 Recreation.gov（120 天前开放、2 天前截止）、一半当天现场卖；2026 年 1–4 月的班次没有存档，按 2026–27 冬季的估；卡斯特州立公园入园证每车 $25，国家公园年卡不能用
  - 西奥多·罗斯福：South Unit 景观环路封了 6 年的那段 2025 年 11 月 25 日修好重开，恢复成 58 公里一圈；North Unit 用中部时间、South Unit 用山地时间，整个公园按 South Unit 算，North Unit 的景点提示里写了时差；Painted Canyon 游客中心 2026 年 10 月 25 日到 2027 年 6 月 15 日冬季关闭；Medora 音乐剧按班次排（19:30，周一停演）；总统图书馆 2026 年 7 月 4 日开馆，分时段入场
  - 只有营位的营地（大盆地 Lehman Creek、巨人柱 Gilbert Ray、瓜达卢佩山 Pine Springs 和 Dog Canyon、恶地 Cedar Pass、风洞 Elk Mountain、西奥多·罗斯福 Cottonwood 和 Juniper）不进默认的酒店安排，只在要提前订的里列出；尖峰石阵营地有帐篷小屋，放进了住宿。2026-10-19 起 Recreation.gov 上的园内营地在 `src/data/campgrounds.ts`，住宿偏好选“露营”才自动排，不选时一键安排住宿仍然不选营地
  - OSM 上画不出来的几条短步道（恶地 Cliff Shelf、化石展示步道，巨人柱 Desert Discovery、Freeman Homestead，瓜达卢佩山 McKittrick 自然步道）地图上不画（`build-trails.mjs` 现在会跳过不到资料长度三成的路线）；新景点还没查 Google 评分；Buck Hill、几个洞穴导览等 5 个景点在 Commons 上没有合适的照片
- 剩下的 11 座国家公园是 2026-10-20、10-21 加的（猛犸洞、康加里、温泉、凯霍加谷、印第安纳沙丘、圣路易斯拱门、皇家岛、航海家、维尔京群岛、美属萨摩亚、奇里卡瓦；目标清单原来写 9 座，对照 `national-parks.ts` 发现漏了圣路易斯拱门，又赶上奇里卡瓦签字）。来源和现况按各公园官网、Recreation.gov、特许经营商整理，每座一份调研记录在 [archive/audit/2026-10-20/](archive/audit/2026-10-20/)（里面有“拿不准的”一节）。新片区：美国南部（猛犸洞、康加里、温泉）、五大湖 · 中西部（凯霍加谷、印第安纳沙丘、圣路易斯拱门、皇家岛、航海家）、美属维尔京群岛、美属萨摩亚；奇里卡瓦放在亚利桑那那一片。几处要知道的：
  - 猛犸洞：洞穴导览的班次按季节、星期分段，只提前一两三个月公布，没收进 `tours.ts`；Green River 渡轮 2026 年 9 月起因水位低停航（只影响开车过河，划船照样）；无障碍导览的电梯坏了，没收
  - 皇家岛：岛上没有车，一日游按“开到 Copper Harbor / Grand Portage 码头 + 渡轮来回 + 岛上约 3–4 小时”算；岛上用东部时间、Grand Portage 的渡轮按中部时间（那两个景点写了 `timeZone`）；要在岛上过夜才能去的（MV Sandy 的几条线、Greenstone Ridge 背包线）标成抽签，自动生成攻略不排；公园 4 月中到 10 月底开
  - 航海家：湖上的地方都按“开到游客中心 + 护林员船团”算，2026 年的船团班次是按 Recreation.gov 公开的余票接口逐天整理的；冬天的冰上公路 1–3 月
  - 维尔京群岛：从圣托马斯岛（STT）到 Red Hook 再坐渡轮到圣约翰岛，左侧行驶；Trunk Bay 每人 $5（16 岁以上，2026 年 10 月起只收卡）
  - 美属萨摩亚：只有檀香山有航班（一周两三班），非美国公民至少提前 72 小时网上申请入境许可；奥夫、塔乌两个岛只能坐小飞机或船，这些景点标成抽签、自动生成攻略不排；星期天和傍晚的 sā（祈祷时间）有讲究，时区 UTC-11，比隔壁独立萨摩亚的阿皮亚晚一整天
  - 奇里卡瓦：不收门票；到登山口的徒步接驳车 2025 年秋天起停了；OSRM 的路网里缺了 Bonita Canyon Drive 上段，山上几个停车场的车程按 `route-fixes.ts` 的 `routeAt` 修正（游客中心到 Massai Point 约 17 分钟）
  - 新机场的租车参考价、Google 评分以外的热度还没补；油价补了 8 个新州的 10-21 快照，维尔京群岛和萨摩亚 AAA 没有
- 东部的大烟山、仙纳度、新河峡谷、阿卡迪亚、大沼泽地、比斯坎、干龟是 2026-10-15 加的（来源和现况按各公园官网、Recreation.gov、特许经营商整理，同一天查的；每条来源在调研笔记里）：
  - 大烟山：不收门票，但停车超过 15 分钟要买停车证（每天 $5、每周 $15、每年 $40，国家公园年卡不能代替），预算里按在园里的天数取日证、周证、年证最便宜的组合（`parkingTags`，`src/data/fees-manual.ts`）；Laurel Falls 2025 年 1 月起整修，NPS 说 2027 年才开（openMonths: []）；Cades Cove 环路 5–9 月每个周三不让车进，按 `weekdays` 写进临时关闭（2027 年按往年估）；Kuwohi（原 Clingmans Dome）路 2026 年 4 月 1 日到 11 月 29 日通车、Roaring Fork 4 月 17 日到 11 月 29 日（WATE 报道写 5 月 1 日，按 NPS 的表）；Helene 飓风后北卡一侧 Cataloochee 谷只能开到 Beech Grove 学校，I-40 州界那段到 2029 年都只有单车道，车程可能偏乐观；Deep Creek 在 Commons 上没有合适的照片
  - 仙纳度：Old Rag 3–11 月要买当日票（前 30 天和前 5 天上午 10 点各放 400 张），主停车场 2026 年施工到 11 月，出发点先用备用停车场；Skyline Drive 没有固定的冬季封路；2025 年 7 月起入口只收卡；Dickey Ridge 游客中心的开放季 NPS 页面两列像是错位了，按 5–10 月写
  - 新河峡谷：桥日 2026 年是 10 月 17 日（10 月第三个周六），当天 US-19 大桥 7:00–17:00 封车、Fayette Station Road 前一天 18:00 到当天 18:00 封路，只写在景点提示里；Kaymoor 矿工步道上段到 11 月 19 日每周一到周四关（公告和地点页日期不一，按公告）
  - 阿卡迪亚：卡迪拉克山顶路 2026 年 5 月 20 日到 10 月 25 日要分时段车证（每车 $6，30% 提前 90 天、70% 提前 2 天美东 10:00 放）；乔丹池屋 2026 年 5 月 15 日到 10 月 23 日营业、每天 9:00–17:00；Precipice 步道游隼繁殖季关闭，按 8–11 月写，今年重开没找到新闻确认；Ocean Path 南段、Schoodic Head 车道、Beech 山环线东段在维修，只写在提示里；停车场时间出自 2018–2019 年的节假日新闻稿
  - 大沼泽地：三个入口园内不通；Flamingo Lodge 2023 年 11 月开业、2026 年照常营业（NPS 住宿页还是 2015 年的旧内容）；Gulf Coast 新游客中心 2025 年 12 月剪彩；Kirby Storter 木栈道东段烧掉了，走不到尽头；Tamiami Trail 上的风扇船按园外写（NPS 把其中三家列为公园的风扇船经营商，在公园东北的扩展区里开）；Nike 导弹基地 12–3 月 10:00–14:00 开放，不是每天都开
  - 比斯坎：船团 2026 年是 Biscayne National Park Institute 在做，按出发码头分 Convoy Point、Coconut Grove 两个片区；Boca Chita 灯塔 2026 年 6 月 25 日重开；遗产游船、浮潜官网没写哪几天开，按每天算
  - 干龟：Yankee Freedom 渡轮每天 8:00 开（7:00 报到），从迈阿密开车过去要 3.5–4 小时，落地当天赶不上；水上飞机和渡轮二选一（`alternativeTo`），杰斐逊堡不单独拆成景点（只能跟着船去）；护城河墙几段在修，Long Key 和 Bush Key 北侧还封着
  - 东部新机场的租车参考价 2026-10-15 补了（原来那段日期已经过了，改查 11 月 5–13 日，同样 8 天）；迈阿密、劳德代尔堡排在前面的都是机场外接驳车小公司的离谱低价，没给参考价，巴港（BHB，季节性）查不到车；新景点还没查 Google 评分，公园内的热度排名空着；油价补了田纳西、北卡、弗吉尼亚、西弗吉尼亚、缅因、佛罗里达 10-15 的快照
- 羚羊峡谷、马蹄湾的水上玩法是 2026-10-15 补的（都在格伦峡谷国家休闲区里，门票每车 $30，国家公园年卡可用）：从 Antelope Point 公共坡道划皮划艇进羚羊峡谷注入鲍威尔湖的那段（单程约 4 公里，到水尽头上岸再往狭缝里走一段），NPS 授权的皮划艇公司名单以 2026-09-25 的页面为准；划到尽头上岸那段算不算纳瓦霍保留地、自己租船去要不要纳瓦霍许可，皮划艇公司和纳瓦霍部落公园说法不一，提示里写“跟着向导到折返点就回头”。鲍威尔湖 10 月 13 日水位 3,519 英尺，Antelope Point 坡道只能手推下水。马蹄湾从 Lees Ferry 坐 backhaul 船逆流上去再划回来（要在 Lees Ferry 免费填 Backcountry River 许可）；Lake Powell Resorts 去彩虹桥、去羚羊峡谷的游船官网写“暂停”，没收
- 电影的官方视频、游戏和动画同款是 2026-10-18 整理的：每个视频都用 YouTube 的 oEmbed 核对过能嵌入、记下频道名，只用片方、发行方、开发商的官方频道和官方授权的 Movieclips，粉丝搬运、剪辑合集、Rotten Tomatoes Classic Trailers 这类不用；51 部里 15 部找到这场戏的官方片段、1 部确认预告片里有这里、26 部只有官方预告片（不确定拍到这里，按钮上写明）、9 部没有。游戏、动画只收开发商、制作方说过参照了这里，或者主流媒体、旅游局报道过的（18 条）；《荒野大镖客 2》《宝可梦》《哔哔鸟》《最终幻想 7 重生》、JOJO《飙马野郎》等只有粉丝考据的没收，《看火人》（肖肖尼国家森林）、《丛林大反攻》（爱达荷）不在网站的公园里，中日韩的作品没找到有官方说法的。游戏里的地方大多改编过，机位是按资料推的会写明。
- 明星同款（`src/data/celebrities.ts`）是 2026-10-15 整理的 12 条：每条都要有新闻报道确认是这个人在这个地方，原帖链接不登录拿不到的（J-Hope、黄致列、张曦雯）只给主页，报道只有截图的（李世荣、李起宇）不给帖子链接、在说明里写清；只有一家报道写明地点、或者地点是按照片推断的标 medium（Lisa 的鲍威尔湖：帖子没打地点，图片描述和 Star News 写的是鲍威尔湖，同一篇报道又说拉斯维加斯 Red Rock Canyon，不可信那一句）。没收的：越过栏杆、爬岩壁拍照被批评后删帖的，进黄石热泉禁区被罚款的，只发了限时动态的，地点只是“看起来像”的，主角是未成年孩子的，来源只有生活资讯频道的。查找范围偏窄：中国大陆明星（微博不登录看不了）一条没找到，黄石、锡安、拱门、夏威夷、阿拉斯加、东部的公园都还没有
- 10-23 核对 #55 加的 15 条明星同款：引用的报道大多 404 或是别的新闻，两个 YouTube 视频不存在，删了 8 条（Jennie 的 Amangiri、威尔·史密斯的蹦极在纳瓦霍保留地不在公园里、凯蒂·佩里、Julie Bowen、BTS、佩德罗·帕斯卡、莫文蔚的扎布里斯基角当时整修关闭、吴彦祖），按找得到的报道改了 7 条：奥巴马是哨兵桥边演讲；麦莉·赛勒斯是 2019 年 9 月、报道只说“似乎”在锡安；Ashley Tisdale 只有一家报道、只写了 2019 年；James Taylor 发在 Facebook（新加的平台）；Jisoo 是 2025 年 7 月；Jennie 的大峡谷、羚羊峡谷是仓库主人按她 Instagram 上的照片认的、没有报道写明，原帖链接待补。这 7 条除了奥巴马都是 medium，拍法没看到原图的不编，只写报道里有的。明星常删帖，原帖打不开就只给主页，不算问题。日期报道只写了年份的写 YYYY
- 阿拉斯加的基奈峡湾、兰格尔–圣伊莱亚斯是 2026-09-29 加的：Exit Glacier 路通常 10 月底到次年 5 月中不通汽车；峡湾游船大约 5–9 月，西北峡湾全天航线的月份是估计的；Kennecott 的私营接驳车没有公开时刻表，季节（5 月 25 日到 9 月 15 日）、间隔（45 分钟）和车程（20 分钟）都是按 NPS 的说明和选矿厂导览季估的；McCarthy Road 是 60 英里砂石路，多数租车公司的合同不允许开
- 海峡群岛只能坐船上岛，每个岛按一整天的行程算，出发点是 Ventura 码头；船票要提前在 Island Packers 订
- 车程来自 OSRM 公共服务，开高速明显偏慢（拉斯维加斯到锡安 227 分钟，实际约 160）。浏览器里现查的（机场、自定义住处到景点）和 `data:travel` 预先生成的车程表都按平均车速校正（`src/lib/drive-speed.ts`）：主要走高速的乘 0.77，山路、园区里的路基本不变；平均已经 54 英里/时以上的（OSRM 用上了路边限速，比如冰川南边的 2 号公路，原始 63 分钟、实际约 65 分钟）不再缩短。2026-09-30 重跑后，跨公园、机场到公园的车程平均短了约 23%，园内的路（优胜美地）不变，死亡谷这种沙漠公路多的短了约 11%
- 车程按自驾算，班车季只能坐班车的路按班车算（`src/data/shuttles.ts`）。班车每站坐多久多是按官方全程时间和站间距离估算的；时刻表只有 2026 年的，之后的年份按同样的日期估算。德纳里公园路巴士本身就是一个景点（时长含坐车），没有再按班车算
- 季节性山路（`scripts/build-roads.mjs`）：冰川的历年表 2023 年以后没更新，2023–2025 年的关闭日期是按当地新闻补的（2024 年 10 月 17 日因结冰提前关，之后有没有短暂重开没查到）；冰川 2013 年政府停摆提前关、没记关闭日期，只算开通。每年秋天路都关了以后，把今年的开通、关闭日期补进 FIXES 再跑 `npm run data:roads`。优胜美地冰川点路 2026 年 9 月 23 日起因 Dome Fire 临时封闭，没算作季节关闭，写在说明里。拉森、落基山的几条路没有能直接读的历年表格式，是逐年整理进 `scripts/data/roads-manual.json` 的（附来源）：Trail Ridge Road 的关闭日期用官方宣布“本季关闭”的那天，实际常提前一两个星期因雪封路、不再重开，所以秋天的把握偏乐观；拉森、Trail Ridge Road 2025 年秋天正赶上联邦政府停摆，关闭日期说不清，秋天不算；Old Fall River Road 2009、2010、2013 年没查到开通日期；火山口湖的历年表只到 2023 年，东环湖路 2023–2026 年分段重修（夏天只能开进去再原路出来，2026 年 9 月下旬才恢复全线通车），这几年都不算。雷尼尔山两条路是 2026-10-01 整理的：只收官方写明了日期的年份，只知道一个范围的（比如 Sunrise Road 2024、2025 年、Stevens Canyon Road 2025 年）没收，公园页上空着；关闭日大多只公布过计划日期（Sunrise Road 查到 5 年、Stevens Canyon Road 2 年），秋天不估；Stevens Canyon Road 2022–2023 年修路、2015 年清理塌方不算，2011 年 9 月起修路封路只算开通；倒影湖在 Stevens Canyon Road 西头，从 Paradise 那边常常比全线早通，不按这条路算。幽鹤谷路（Takakkaw Falls）、Exit Glacier 路 2026-10-01 也查过（国王峡谷 180 号公路当时也查过，只找到 3–7 年；11-21 派助手按 NPS 路况页存档补到开通 9 年、关闭 11 年，加进了季节性山路）：官方没有历年表，能对上来源的确切年份只有 3–7 年，不够按往年估，没收；查到的规律（幽鹤谷路 6 月中旬开、加拿大感恩节后的星期二关，Exit Glacier 路 5 月中下旬的周五开，180 号公路 4 月第四个周五开、11 月中旬关）和景点现有的开放说明一致
- 游客人次（`npm run data:visits`）是 NPS 各公园按自己的方法统计的（车辆计数器乘每车人数、门口计数等），方法改过的年份前后不完全可比：红木 2025 年比上一年多了九成多、北瀑布多了近两倍，石化林 2025 年少了四成多（10 月停摆闭园，其他月份也少）。2025 年 10 月 1 日到 11 月 12 日联邦政府停摆，卡尔斯巴德洞窟 10 月是 0、白沙和火山口湖 10 月也少很多，按月的人数不算这几个月；拉森 2024 年 8 月（Park Fire）、甘尼森黑峡谷 2025 年 7–8 月（南缘山火）同理。北瀑布国家公园本身一年只有几万人次，20 号公路、Diablo 湖一带算在 Ross Lake 国家休闲区（`rola`），公园页另外说三处加起来的数字。加拿大的公园没有按月的数字；贾斯珀 2024–25 财年赶上 2024 年 7 月的山火（全园疏散），只有平常的一半
- 世界遗产、暗夜公园和媒体推荐（`src/data/honors.ts`）是 2026-10-02 整理的。媒体推荐只收条目就是这座公园、围绕它，或者是公园里的体验、住宿的；整个州、地区的条目顺带提一句、只在图片说明里出现的不收（Lonely Planet 2024 的蒙大拿、2026 的缅因、2027 的新墨西哥和阿拉斯加，国家地理 2026 的毛伊岛、2024 的西弗吉尼亚漂流）。Lonely Planet 2025 的“被低估的公园”榜（峡谷地第一、航海家第二）只在书里，网上只有 Time Out 等媒体转述，没收。Lonely Planet 没有单独的条目页，2026 年的链接到 Wayback 存档；2027 年的（2026 年 9 月 22 日公布）链接到现在的页面。国家地理 2027 年的榜单一般 10 月下旬公布，到时候补。U.S. News 的名次不记，数组按代码排。暗夜公园：大峡谷 2016 年临时认证、2019 年正式认证，按 2019 年；恶地的地点页写 2025 年认证，2026 年 7 月才公布
- 停车场（`src/data/parking.ts`）是 2026-10-03 按各公园官网整理的 29 个停车场、62 个景点：只收官方写明了大概几点停满的（拱门“夏天很多步道口 7:30 前就满”、约书亚树“热门的 9 点前去”、黄石“10 点到 18 点车位最紧张”这种建议也算），只说“很快就满”的（锡安 Canyon Overlook、冰川 Avalanche Creek、大提顿 String Lake、布莱斯各观景点、Lake Louise 湖边）和只有民间说法的（Johnston Canyon、Rainy Pass、马蹄湾）没收。几个时间比较旧：锡安游客中心 8 点出自 2021 年劳动节的新闻稿（现在的页面只说“一早或者上午”）、Glacier Gorge 6 点出自 2019 年（实行 Timed Entry 以前）、洛根山口 8:30 到 16:00 出自已经下线的旧页面；冰川 2026 年起洛根山口限停 3 小时，周转会快一些。月份是官方说的旺季（没写的按 6–9 月）
- 奇里卡瓦（Chiricahua）2026 年 10 月 20 日签字升为第 64 座国家公园（H.R. 6830，边界、管理不变；KOLD、KGUN9、Tucson.com 10-21 的报道），10-21 加进网站。以后再有新的国家公园：国会通过后写进 `pendingPark`，签了以后在 `src/data/national-parks.ts` 加一行、`pendingPark` 改回 undefined，跑 `npm run data:visits`
- 游船、导览团的班次（`src/data/tours.ts`）是 2026-10-01 按各家官网整理的 2026 年时刻表（Major Marine Tours 已经公布的长线用的是 2027 年的日期），之后的年份按同样的日期和时间估；基奈峡湾的几条航线把 Kenai Fjords Tours 和 Major Marine Tours 两家的班次合在一起；Diablo 湖游船官网只写了几点开始报到，按报到开始算。德纳里的公园路巴士大约 30 分钟一班，按一般开放时间算；海峡群岛的船、羚羊峡谷的导览团、约书亚树的 Keys Ranch 还没收
- 住处的营业季节（`src/data/lodging-seasons.ts`）是 2026-10-18 按 NPS 各公园的 operating dates、lodging 页面和特许经营商、旅馆自己的网站整理的（起因：10 月下旬的雷尼尔山行程 4 晚都排在 9 月底就关门的天堂旅馆）。公布的关门日期有的是最后一晚、有的是退房那天：写明了的（天堂旅馆 9 月 30 日中午关门、冰川 Xanterra 几家关门那天只供早餐）按最后一晚，看不出来的照抄（可能多算一晚）。黄石 Old Faithful Snow Lodge 冬季（12 月中到 3 月初）只能坐雪地车进去，自驾的行程不算；Mammoth 酒店 2026 年 4 月 24 日开到 2027 年 3 月 7 日。几家只查到月份或“early/mid/late”的按估计写（卡斯特州立公园的三家、大沙丘的两家、The Crossing、Sunwapta Falls、Cathedral Mountain）；Bryce Canyon Lodge 官网打不开，按 National Parks Traveler 引用官网的日期；Bear Track Inn、Glacier Bay Country Inn 官网只写“夏天”。城镇、地区（Moab、Jackson、Banff……）按全年营业算；阿拉斯加的小地方（Gustavus、Copper Center、McCarthy、Cooper Landing、Denali 入口北边的酒店区）大部分只在夏天营业，按夏季算。Babcock、Moose Pass 没查到，没写。大峡谷南缘园内住宿 2026 年 8 月 31 日起因山洪停止过夜接待：Village 的几家关到 11 月 19 日（Xanterra 10 月 13 日的公告），Yavapai 没公布重开日期。每年春天把新一年的日期补进去。
- 营地的开放季节也写在同一张表里（2026-10-26/27）：按各公园 NPS campgrounds / Operating Hours 页和特许经营商页核对；有明确 2026 日期的照抄（黄石、优胜美地关营当天按前一晚、大提顿、大峡谷 Desert View、布莱斯 Sunset、印第安纳沙丘 Dunewood、梅萨维德 Morefield 等），只写到月份的按估计并在注释标明（雷尼尔山、落基山、冰川、拉森、红杉与国王峡谷、雪兰多、海峡群岛等）。全年开的不写（如黄石 Mammoth、优胜美地 Upper Pines / Camp 4、奥林匹克 Hoh / Kalaloch、拉森 Southwest 冬天步行营位、落基山 Moraine Park 冬营）。没查到可靠日期、本批没写的：火山口湖 Lost Creek、大提顿 Colter Bay marina end-ties、以及不少南部沙漠园（约书亚树、死亡谷等）和阿卡迪亚等（多数全年或资料未核实）。Ohanapecosh 2026 年整年关闭（改建）。
- 预约规则（`src/data/bookings.ts`）是 2026-09-28 按官方页面整理的，没查到官方写明的就没收（比如 Yavapai Lodge 提前多久开订）；2027 年的季度抽签日期、Moraine Lake 班车开订日这类还没公布的，按 2026 年的写并在说明里注明
- 不爬小红书（没有 API，有法律风险）；博主内容只做摘要 + 链接 / 嵌入
- 博主路线（`src/data/creators.ts`）是 2026-09-26 整理的：中文 YouTube 视频多数读了“内容转文字”的文稿；外语视频整理时 YouTube 的文稿接口返回 400（不绕过），只按简介和章节整理，章节名起得很文艺的（比如 Kay & ZooKatsu）地点是我们按顺序对应的；国籍没核实的博主只标语言；Reddit 在内置浏览器里打不开、X 搜索要登录、4travel 拒绝访问，暂时都没收。B 站视频大多只有标题、标签和很短的简介（AI 字幕要登录，不登录），信息少的会标明；内容是转述，不照抄原话。播放量是快照。2026-10-03 补充了中文路线：YouTube 12 条（都读了文稿），B 站图文 4 篇（B 站专栏里讲美国国家公园的很少，搜到的多是壁纸、游戏和国内游记；疑似搬运号、旅行社广告、转自小红书的没收）；B 站视频的字幕要登录才拿得到，改成只下载音频（yt-dlp）、在本机显卡上用 faster-whisper（large-v3-turbo）转文字，转完删掉音频，这些视频的 basis 也写 transcript。机器识别的地名常有错字（“拱门”听成“古蒙”、Moab 听成 Mowave），整理时对照景点表和上下文改；只有配乐、没有解说的视频转不出东西，还是按简介整理。博主去的那年的预约、门票规则写成“她去的那年”，和现在不一样的（比如大峡谷 2026 年山洪后峡谷里没有饮水）补一句现在的情况
- 机票自用抓取只在点“查机票价格”时请求，同一查询缓存 6 小时、两次间隔至少 3 秒；页面结构变了或者被拦就返回空，只给链接。开发模式默认开，部署后要设 `SELF_USE_SCRAPE=1`（旧名 `PRICE_SCRAPE` 也认）才开，这个开关也管 AAA 实时油价和 Google 网页翻译；公开上线前换成 SerpApi 等正式接口
- 租车参考价是手动快照，淡旺季差很多，只当参考；洛杉矶最便宜的几家是机场外的小公司。油价读不到 AAA 时用 2026-09-26 的快照
- 公告翻译是机器翻译，质量一般（MyMemory 常把地名直译，比如 Mormon Row），以原文为准；配 DeepL 免费 key 会好很多。同一段原文只翻一次、缓存 30 天；MyMemory 额度用完或被限流后暂停 6 小时，译不出来就只显示原文
- 预算里的住宿、餐饮用 GSA 联邦出差标准，旺季和园内酒店通常更贵；阿拉斯加和加拿大不在 GSA 范围里，按其他几晚平均估（整趟都没有的话按每晚 $150、每人每天餐饮 $68）

## 待办

- [x] 申请 api.data.gov 免费 key：https://api.data.gov/signup/ （NPS、NLR、GSA 通用；DEMO_KEY 每小时只有 30 次；已在 Vercel 和本机 `.env.local` 设好）
- [ ] （可选）申请 SerpApi 免费 key：https://serpapi.com （每月 250 次，机票价格更稳定，部署后也能用）
- [x] 初始化项目骨架：Next.js 16 + TypeScript + Tailwind
- [x] 部署到 Vercel（https://team-peach-five.vercel.app ，见 [GUIDE.md](GUIDE.md#6-部署网站)）
- [ ] 需要存数据时再上 Postgres + PostGIS（如 Supabase）
