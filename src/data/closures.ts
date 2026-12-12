// 临时关闭：施工、山洪、山火、火山活动这类不是每年都有的封路、封步道（每年冬天封的季节性山路在 roads.ts，开放月份写在景点的 openMonths）。
// 自动生成攻略排到关着的日子就不排、写明原因；手动排的行程在那天那个景点下面提醒；公园页“开放情况”里列出来。
// 2026-10-13 按 NPS 公告（alerts 接口的 Park Closure 和各公园 Current Conditions 页面）、Parks Canada 公告逐个核对过；
// 之后每过几周再核对一次，重开了就把 reopen 改成重开那天（或者整条删掉），checked 改成核对的日期。

export interface TempClosure {
  /** 关闭的景点 id */
  attractions: string[];
  /** 从哪天起关（这天起去不了） */
  from: string;
  /** 预计哪天重开（这天起能去）；null 是没公布 */
  reopen: string | null;
  /**
   * 重开时间没公布、但肯定要很久的（要修好几年的工程、山火后的边坡）：一直当关着。
   * 不填的话，核对那天起 UNKNOWN_REOPEN_DAYS 天内当关着，再往后只提醒“可能还关着，出发前看公告”
   */
  longTerm?: boolean;
  /**
   * 只在每周这几天关（0 是星期日）：大烟山 Cades Cove 环路 5–9 月每个周三不让车进。
   * 不填就是 from 到 reopen 之间天天关。每年都有、但下一年还没公布的，按往年的规律另写一条
   */
  weekdays?: number[];
  /** 为什么关、有什么替代 */
  reasonZh: string;
  source: string;
  /** 最后核对的日期 */
  checked: string;
}

/** 没公布重开时间的临时关闭，核对后这么多天内当关着 */
export const UNKNOWN_REOPEN_DAYS = 90;

export const tempClosures: TempClosure[] = [
  {
    attractions: ["mora-silver-falls"],
    from: "2026-10-05",
    reopen: null,
    reasonZh:
      "Grove of the Patriarchs 停车场 10 月 5 日起关闭，这条线原来的起点停不了车；可以停 Cowlitz Divide 停车场，沿 Eastside Trail 往南走过去，或者从 123 号公路那头的步道口进。",
    source: "https://www.nps.gov/mora/planyourvisit/trails-and-backcountry-camp-conditions.htm",
    checked: "2026-11-20",
  },
  {
    attractions: ["bibe-balanced-rock"],
    from: "2026-10-16",
    reopen: null,
    reasonZh: "Grapevine Hills Road 封闭，重开时间未定，开车到不了平衡石的步道口；可以改走奇索斯盆地的 Window、Lost Mine 步道。",
    source: "https://www.nps.gov/bibe/planyourvisit/conditions.htm",
    checked: "2026-10-16",
  },
  {
    attractions: ["brca-peekaboo-loop"],
    from: "2026-08-28",
    reopen: null,
    reasonZh:
      "8 月 28 日暴雨后，从 Bryce Point 下去的 Bryce Connector Trail 关闭，重开时间未定；可以从 Sunset Point 沿纳瓦霍环线下到谷底，再接 Peekaboo Loop（Wall Street 一侧也关着，走 Two Bridges 那边）。",
    source: "https://www.nps.gov/brca/planyourvisit/conditions.htm",
    checked: "2026-10-16",
  },
  {
    attractions: ["grba-scenic-drive", "grba-alpine-lakes", "grba-bristlecone-grove", "grba-wheeler-peak"],
    from: "2026-10-08",
    reopen: null,
    reasonZh:
      "惠勒峰景观道 10 月 8 日起封路过冬，一般要到第二年 6 月雪化后才重开；冬天景观道下段 Upper Lehman Creek 一带以下还能去，Lehman Caves 导览照常。",
    source: "https://www.nps.gov/grba/planyourvisit/conditions.htm",
    checked: "2026-10-16",
  },
  {
    attractions: ["care-capitol-gorge"],
    from: "2026-10-15",
    reopen: null,
    reasonZh: "国会峡谷的土路封闭，重开时间未定；可以改走 Grand Wash，或者在景观道上看 Cassidy Arch 一带。",
    source: "https://www.nps.gov/care/planyourvisit/conditions.htm",
    checked: "2026-10-16",
  },
  {
    attractions: ["grca-lipan-point"],
    from: "2026-06-22",
    reopen: "2026-12-24",
    reasonZh:
      "利潘点和进去的支路 2026 年 6 月 22 日到 12 月 23 日翻修（重铺路面、重修步道），整段不开放；Desert View Drive 上的莫兰点、沙漠景观点照常开。走 Tanner 步道的停在西边约 300 米的 No Name Point 走过去，64 号公路路边不能停车。",
    source: "https://home.nps.gov/grca/learn/news/lipan-point-closure-2026.htm",
    checked: "2026-11-20",
  },
  {
    attractions: ["zion-watchman-trail"],
    from: "2026-08-31",
    reopen: null,
    reasonZh:
      "守望者步道 2026 年 8 月底起因维修关闭，重开日期未定；可以改走同样从游客中心出发、几乎没有坡的帕鲁斯步道，或坐班车去河滨步道。",
    source: "https://www.nps.gov/zion/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["badl-notch-trail"],
    from: "2026-08-31",
    reopen: null,
    reasonZh:
      "Notch 步道和步道两侧 30 米内全部封闭，NPS 在修已经不安全的那段木梯，没有公布重开日期；可以改走同一个停车场的 Door、Window 步道，或者去 Saddle Pass 爬一段恶地之墙。",
    source: "https://www.nps.gov/badl/planyourvisit/conditions.htm",
    checked: "2026-11-20",
  },
  {
    attractions: ["meve-far-view-sites"],
    from: "2026-09-17",
    reopen: null,
    reasonZh:
      "去 Far View Sites 和 Cedar Tree Tower 的支路因道路施工封闭，车辆和行人都不能进；可以去 Mesa Top Loop 看同样是台地顶村落的半地穴屋和 Mesa Top Sites。",
    source: "https://www.nps.gov/meve/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["cave-walnut-canyon-drive"],
    from: "2022-08-01",
    reopen: null,
    longTerm: true,
    reasonZh:
      "2022 年 8 月的山洪冲毁了这条砂石路，NPS 计划重新设计更耐冲刷的路基，施工排在联邦 2027 财年，重开时间未定；可以改去进园公路边的胡桃峡谷观景台，或走游客中心旁的奇瓦瓦沙漠自然步道。",
    source: "https://www.nps.gov/cave/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["crla-cleetwood-cove"],
    from: "2026-01-01",
    reopen: "2029-07-01",
    longTerm: true,
    reasonZh:
      "唯一能下到湖边的步道和码头整体重建、全线关闭，NPS 预计 2029 年夏季重开，这期间没有湖上游船，也上不了巫师岛；可以改走守望者峰、加菲尔德峰或斯科特山步道从高处看湖。",
    source: "https://www.nps.gov/crla/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["jasp-maligne-canyon"],
    from: "2024-07-24",
    reopen: null,
    longTerm: true,
    reasonZh:
      "2024 年山火后峡谷两侧山坡不稳，从第一桥停车场到第五桥路口一段禁止进入，重开时间未定（冬季的峡谷冰上徒步也去不了）；可以改去同在玛琳湖路上的药湖和玛琳湖。",
    source: "https://parks.canada.ca/pn-np/ab/jasper",
    checked: "2026-10-13",
  },
  {
    attractions: ["jasp-mount-edith-cavell"],
    from: "2024-07-24",
    reopen: null,
    longTerm: true,
    reasonZh:
      "2024 年山火后 Cavell 路两侧山坡不稳，车辆和行人都不能进，冰川之路和 Cavell 草甸步道也关闭；Parks Canada 计划 2026 年秋到 2027 年春加固边坡，重开时间以公告为准。可以改去冰原大道上的阿萨巴斯卡冰川。",
    source: "https://parks.canada.ca/pn-np/ab/jasper",
    checked: "2026-10-13",
  },
  {
    attractions: ["whsa-interdune-boardwalk"],
    from: "2024-04-01",
    reopen: null,
    longTerm: true,
    reasonZh:
      "2024 年 4 月一架 F-16 坠毁在园内，沙丘大道第 3–5.5 英里划为安全走廊（可以开车通过，但不能停车、下车），木栈道随之关闭，重开时间未定；可以改走沙丘生命自然步道、干湖步道，或直接开到沙丘中心。",
    source: "https://www.nps.gov/whsa/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["bibe-santa-elena-canyon", "bibe-hot-springs"],
    from: "2026-10-01",
    reopen: null,
    reasonZh:
      "山洪冲毁了路面：Cottonwood 营地到圣埃伦娜峡谷的铺装路、Hot Springs Road 都封着（Old Maverick Road、River Road 也封了），重开时间未定，开车到不了这两个步道口；可以去奇索斯盆地的 Window、Lost Mine 步道，或者 Boquillas 峡谷。",
    source: "https://www.nps.gov/bibe/planyourvisit/conditions.htm",
    checked: "2026-11-20",
  },
  {
    attractions: ["sagu-bajada-loop", "sagu-valley-view-overlook", "sagu-signal-hill"],
    from: "2026-09-11",
    reopen: null,
    reasonZh:
      "9 月的暴雨山洪冲坏了路面，西区整条 Bajada 环线（Hohokam Road、Golden Gate Road）禁止进入，修好才重开；西区的红山游客中心、Desert Discovery 步道、King Canyon 步道口照常开放，东区全部开放。",
    source: "https://www.nps.gov/sagu/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["grte-moose-wilson-road"],
    from: "2026-09-08",
    reopen: "2026-11-16",
    reasonZh:
      "Moose-Wilson Road 北段（LSR 保护区到 Moose）施工封闭到 11 月 15 日，之后接着冬季封路；保护区可以从南边 Teton Village 一侧开进去。",
    source: "https://www.nps.gov/grte/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["havo-keanakakoi"],
    from: "2026-10-01",
    reopen: null,
    reasonZh:
      "山顶地震增多、火山活动不稳，Keanakākoʻi 这一侧（老环山公路、附近观景点和通到这里的火山口边缘步道）临时关闭，Devastation 停车场照常开放；可以去 Uēkahuna、Kīlauea 观景台看火山口。",
    source: "https://www.nps.gov/havo/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["havo-mauna-loa-road"],
    from: "2026-09-23",
    reopen: "2026-10-30",
    reasonZh:
      "第一道牛栏到观景台一段因伐树全封（到 10 月 29 日），车、人、自行车都不能进，为之后的道路整修做准备（Kīpukapuaulu 步道也因危险树木关闭，没有重开日期）。",
    source: "https://www.nps.gov/havo/planyourvisit/conditions.htm",
    checked: "2026-10-13",
  },
  {
    attractions: ["glac-two-medicine-lake", "glac-running-eagle-falls"],
    from: "2026-09-08",
    reopen: null,
    longTerm: true,
    reasonZh:
      "Two Medicine 路改造：9 月 8 日起封到 Running Eagle Falls 步道口，9 月中下旬起从 49 号公路路口全封，露营地整年关闭；工程预计 2027 年底完工（可能拖到 2028 年），2027 年夏天能不能进还没公布；可以改去东侧的圣玛丽湖和 Many Glacier。",
    source: "https://www.nps.gov/glac/planyourvisit/conditions.htm",
    checked: "2026-10-15",
  },
  {
    // 2023 年起每年都有，2027 年的日期还没公布，按往年 5 月第一个到 9 月最后一个周三估
    attractions: ["grsm-cades-cove", "grsm-abrams-falls"],
    from: "2027-05-05",
    reopen: "2027-09-30",
    weekdays: [3],
    reasonZh:
      "Cades Cove 环路每年 5 月初到 9 月底的周三全天不让机动车进（2027 年的日期按往年估，还没公布），只能走路或骑车；Abrams Falls 的步道口在环路中段，也开不过去。想开车看就换一天。",
    source: "https://www.nps.gov/grsm/planyourvisit/cades-cove-vehicle-free-days.htm",
    checked: "2026-10-15",
  },
  {
    attractions: ["grte-taggart-lake"],
    from: "2027-05-01",
    reopen: null,
    // 计划 2027 年 11 月完工，公布重开日期后改成那天
    longTerm: true,
    reasonZh:
      "Taggart Lake 步道口改造（扩成约 140 个车位），2027 年 5 月 1 日起步道口和步道全部关闭，徒步、骑马都不行，预计 2027 年 11 月完工；2027 年想去塔格特湖只能从北边沿 Valley Trail 走过去（比如从 Lupine Meadows 步道口），或者改走隐秘瀑布 · 灵感点。",
    source: "https://www.nps.gov/grte/planyourvisit/park-construction.htm",
    checked: "2026-10-20",
  },
  // 红木：每月第一个周六的 Hike and Bike Day（10 月到次年 5 月），按天写 2026–27 季剩下的几天
  ...(
    [
      ["2026-11-07", "2026-11-08"],
      ["2026-12-05", "2026-12-06"],
      ["2027-01-02", "2027-01-03"],
      ["2027-02-06", "2027-02-07"],
      ["2027-03-06", "2027-03-07"],
      ["2027-04-03", "2027-04-04"],
      ["2027-05-01", "2027-05-02"],
    ] as const
  ).map(([from, reopen]) => ({
    attractions: ["redw-newton-b-drury-parkway"],
    from,
    reopen,
    reasonZh: "10 月到次年 5 月每月第一个周六是 Hike and Bike Day，牛顿·德鲁里风景道这天不让机动车开，只能步行或骑车；开车改走平行的 101 公路。",
    source: "https://www.nps.gov/redw/planyourvisit/conditions.htm",
    checked: "2026-10-20",
  })),
  {
    attractions: ["cuva-towpath-bike"],
    from: "2026-08-24",
    reopen: "2026-11-21",
    reasonZh:
      "Towpath 的 Boston 步道口到 Peninsula（Lock 29 步道口）一段整修、Stumpy Basin 木栈道整个重建，暂定 8 月 24 日到 11 月 20 日关闭（2027 年 3 月 29 日到 4 月 21 日还要再关一次）。可以骑北段（Boston 以北）或南段（Peninsula 以南到 Beaver Marsh），中间这段改坐火车。",
    source: "https://www.nps.gov/cuva/planyourvisit/conditions.htm",
    checked: "2026-10-20",
  },
  {
    attractions: ["cuva-towpath-bike"],
    from: "2027-03-29",
    reopen: "2027-04-22",
    reasonZh: "Towpath 的 Boston 到 Peninsula 一段第二期整修，暂定 2027 年 3 月 29 日到 4 月 21 日关闭；可以骑北段或南段。",
    source: "https://www.nps.gov/cuva/planyourvisit/conditions.htm",
    checked: "2026-10-20",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 AE42D9D7-0D68-415A-8E6A-58B7CDBBA8D7）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["chis-anacapa-island"],
    from: "2026-12-11",
    reopen: null,
    reasonZh: "NPS 公告：Temporary closure of Anacapa Island Campground（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "",
    checked: "2026-12-11",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 4601C1AF-C24B-4B6D-B356-10E6DF98CB63）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["crla-rim-village","crla-steel-visitor-center","crla-snowshoe-walk"],
    from: "2026-12-11",
    reopen: null,
    reasonZh: "NPS 公告：Road from Park Headquarters to Rim Village is Temporarily CLOSED（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "",
    checked: "2026-12-11",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 A3F9B63A-B7B6-46BA-91C5-1F381D30D921）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["grsm-newfound-gap","grsm-alum-cave","grsm-chimney-tops","grsm-charlies-bunion"],
    from: "2026-12-11",
    reopen: null,
    reasonZh: "NPS 公告：U.S. Hwy 441/Newfound Gap Road is Closed（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "https://www.nps.gov/grsm/planyourvisit/conditions.htm",
    checked: "2026-12-11",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 FFA5927E-AD2A-441D-AE2F-2ECF76B18D85）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["jotr-cholla-garden"],
    from: "2026-11-30",
    reopen: null,
    reasonZh: "NPS 公告：Cholla Cactus Garden Trail & Parking Lot Full Closure（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "https://www.nps.gov/jotr/learn/news/20261130trailclosures.htm",
    checked: "2026-12-11",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 8B02938E-D0B2-4BF7-9025-E04E4D6327B3）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["mora-narada-falls","mora-paradise-visitor-center","mora-christine-falls","mora-trail-of-the-shadows","mora-longmire"],
    from: "2026-12-11",
    reopen: "2026-12-12",
    reasonZh: "NPS 公告：Paradise Road Status: Gate closed at Longmire, projected to open tomorrow（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "https://www.nps.gov/mora/planyourvisit/winter-travel.htm",
    checked: "2026-12-11",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 6136DC5B-D12B-4F2A-95FD-8ED93B595944）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["pefo-painted-desert-vc","pefo-tiponi-point","pefo-tawa-point","pefo-painted-desert-inn","pefo-pintado-point","pefo-onyx-bridge"],
    from: "2026-12-11",
    reopen: null,
    reasonZh: "NPS 公告：Painted Desert Visitor Center Closed for Construction（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "",
    checked: "2026-12-11",
  },
  {
    // 2026-12-11 每晚读公告自动提议（公告 13B2A38C-C7D9-4FE4-9F5D-BFCB471BCE00）：核对公告原文，把 reasonZh 改成中文说明再合并
    attractions: ["seki-general-grant"],
    from: "2026-12-11",
    reopen: null,
    reasonZh: "NPS 公告：Some Trails Closed in the Grant Grove Area Due to Prescribed Burn Activity（每晚读公告自动提议，机器读取；合并前改成中文说明、写上替代办法）",
    source: "https://www.nps.gov/maps/full.html?mapId=98f33b85-31e2-47ac-b0ba-b319e8c5ab92",
    checked: "2026-12-11",
  },
];
