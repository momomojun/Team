"""Intake：把用户的话整理成 TripRequest（copilot/contracts/trip-request.v1.schema.json）。

分工（沿用 experiments/local-model-validation/v3 的做法）：
- 模型只从**当前这条消息**里逐字摘出片段（公园、日期、天数、出发地、同行的人、偏好），不计算、不判断；
- 代码检查片段确实在原话里，再把片段读成代码、日期、天数，保存对话状态，决定下一句问什么。

和 V3 比修好的问题：
1. 否定了候选日期以后再说“是的”，不会确认被否定的那个；
2. 先说“2027年12月”再说“12月19日”，年份留着；
3. “我选第二种”“第2个”“选适中”都能对上选项；
4. 摘出的片段和原话比较前先规范化，“6天”和“6 天”算同一个；
5. 追问不露出 preferences 这类内部字段名，模型摘错的片段直接丢掉、记在 trace 里，不让用户替模型改错。
"""
from __future__ import annotations

import copy
import datetime as dt
import re
from dataclasses import dataclass, field
from typing import Any

from . import catalog, prompts
from .dates import EN_NUMBERS, ZH_NUMBER, zh_number, DAYS_RE, DAYS_RI, WEEK_RE, DateParts, date_range_days, expand_date_words, merge, next_occurrence, parse_date_spans, parse_days, relative_date, relative_month, weekday_range
from .knowledge import group_mention, group_parks, inside_place_name
from .providers import Provider, ProviderError
from .text import contains, normalize

LIST_FIELDS = ("parks", "dates", "party", "preferences")
TEXT_FIELDS = ("duration", "origin", "destination")
FIELDS = LIST_FIELDS + TEXT_FIELDS
EXTRACTION_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": list(FIELDS),
    "properties": {
        **{key: {"type": "array", "maxItems": 12, "items": {"type": "string", "minLength": 1, "maxLength": 96}} for key in LIST_FIELDS},
        **{key: {"type": ["string", "null"], "maxLength": 96} for key in TEXT_FIELDS},
    },
}
MAX_DAYS = 14
# “我还要去红木”“顺便去一下红木”“also Redwood”：在已经说过的公园上再加一座，不是换成它
ADD_PARK = re.compile(r"还要去|还想去|还去|也要去|也想去|也去|再去|再加|加上|加一座|顺便|顺路去|一起去|\balso\b|\btoo\b|\badd\b|\bplus\b|as well", re.I)
# “把布莱斯加回来”“三个都去”“both”：把说到的公园和原来的合在一起（12-06 难的长对话 H01：以前只剩布莱斯）
ADD_BACK = re.compile(r"加回来|加回去|也去|都去|都要去|全都去|全去|[两三四五六]个都|都玩|一起玩|\bboth\b|\ball (?:three|four|of them)\b|\bback in\b", re.I)
# 这座公园不去了：说在公园名字前面的（“不去布莱斯”“去掉布莱斯”“instead of Bryce”）、后面的（“布莱斯不去了”“把布莱斯换成大峡谷”）
DROP_BEFORE = re.compile(r"(?:不去|去掉|删掉|删除|不要|取消|换掉|拿掉|跳过|\bskip|\bdrop|\bremove|\binstead of)\s*(?:了|掉)?\s*$", re.I)
DROP_AFTER = re.compile(r"^\s*(?:就|也|先|还是|那个)?\s*(?:不去|不要|不玩|算了|去掉|删掉|取消|拿掉|换成|改成|换掉|\bis out\b)", re.I)
# 改出发日期的说法：有这些词，说到的星期几才是新的出发日；没有、又落在这趟里面的（“周六想睡个懒觉，10点以后再出门”）是在说行程里的某一天
MOVE_START = re.compile(r"改|换|推迟|提前|延后|挪|出发|开始|动身|启程|\binstead\b|\bchange|\bmove|\bstart|\bdepart|\bleave on", re.I)
DAY_ACTIVITY = re.compile(r"\d{1,2}\s*点|睡|懒觉|休息|出门|早上|上午|中午|下午|晚上|那天|当天|\bmorning\b|\bevening\b|\bsleep in\b|\d\s*(?:am|pm)\b", re.I)
MONTH_FIX = re.compile(r"(?:是|改成|改到|换成|换到|应该是|其实是)\s*(\d{1,2}|" + ZH_NUMBER + r")\s*月(?!\s*\d)|"
                       r"(\d{1,2}|" + ZH_NUMBER + r")\s*月份?\s*(?:才对|不是)")
# 回答“从哪个机场进出”时，同一句里还有别的条件（天数、日期、节奏、同行的人、住宿）
MORE_CONDITIONS = re.compile(r"[\d一二两三四五六七八九十]\s*(?:天|日|晚|夜|周|个?星期|月)|号|轻松|悠闲|适中|紧凑|多看|节奏|"
                             r"带|孩子|小孩|老人|爸妈|父母|露营|民宿|酒店|\bdays?\b|\bnights?\b|\bweeks?\b|\bpace\b|\brelaxed\b|\bkids?\b", re.I)
# 同行里有老人：“我妈70多了”“my dad is 72”“in their 70s”（12-07 hard-v2：模型只摘了“坐轮椅”，三个模型都没记成老人）
SENIOR_AGE = re.compile(r"(?<!\d)([6-9]\d)\s*多?\s*(?:岁|了)|\bin\s+(?:their|his|her|my|our)\s+(?:late\s+|early\s+|mid\s+)?([6-9]0)s\b|"
                        r"\b(?:is|are|turning|turned|aged?)\s+([6-9]\d)\b(?!\s*(?:miles?|mi\b|km|minutes?|mins?|degrees?|°|%|dollars?|\$))|"
                        r"\b([6-9]\d)\s*(?:years?\s*old|yrs?\s*old|yo\b|y/o)", re.I)
# 问“能推婴儿车吗”“坐轮椅能去吗”：说明同行有婴儿车、轮椅（模型常只把它当成问题、不摘进同行的人）
PARTY_GEAR = (("stroller", re.compile(r"婴儿车|推车|bb车|\bstrollers?\b|\bprams?\b", re.I)),
              ("wheelchair", re.compile(r"轮椅|\bwheelchairs?\b", re.I)))
# 节奏：模型常不摘口语的说法（“ok let's do 3 days, nothing too crazy”，12-07 hard-v2 V06，三个模型都又问了一遍节奏）
PACE_HINT = re.compile(r"nothing (?:too )?(?:crazy|intense)|not too (?:crazy|intense|busy|packed)|take it easy|keep it (?:easy|chill|light|low[- ]key)|"
                       r"\b(?:chill|relaxed|slow|easy|easygoing|leisurely) pace\b|轻松点|轻松一点|节奏轻松|别太累|不要太累|不想太累|悠闲点|慢慢玩", re.I)
NO_GEAR = re.compile(r"不带|没有|不用|不需要|without|\bno\s+(?:stroller|wheelchair)|don'?t\s+(?:have|bring|need|use)", re.I)
REGION_ZH = {"PDX": "俄勒冈州", "PWM": "缅因州", "IAD": "杜勒斯", "DCA": "里根"}
# 同一个月里的日期范围，后一个只写了日子：“June 3-7 2027”“6月3日到7日”（“到7月2日”“3-7 days”不算）
SAME_MONTH_RANGE = re.compile(r"(?<!\d)(\d{1,2})\s*(?:日|号|st|nd|rd|th)?\s*(?:-|–|—|~|～|到|至|\bto\b|\bthrough\b|\buntil\b)\s*"
                              r"(\d{1,2})(?!\d)(?!\s*(?:月|天|晚|夜|days?\b|nights?\b))", re.I)

PACE_OPTIONS = [
    {"value": "relaxed", "zh": "轻松玩", "en": "Take it easy", "zhNote": "每天少安排一些，多留休息时间", "enNote": "fewer stops, more downtime"},
    {"value": "normal", "zh": "适中", "en": "Balanced", "zhNote": "主要景点都看，也留一些空", "enNote": "the main sights with some breathing room"},
    {"value": "packed", "zh": "多看一些", "en": "See as much as possible", "zhNote": "多排景点，起得早一点", "enNote": "more stops and earlier starts"},
    # 10-28 加的最慢一档（网站的“悠闲”）：放在“多看一些”后面，前三个的序号不变（试用的人回“3”就是多看一些）
    {"value": "leisurely", "zh": "更悠闲", "en": "Even slower", "zhNote": "一天最多四个地方，每处多待一会儿", "enNote": "at most four places a day, more time at each"},
    {"value": "default", "zh": "还没想好", "en": "Not sure yet", "zhNote": "先按适中排一版，之后可以改", "enNote": "start balanced and adjust later"},
]
ORDINALS = {"一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9,
            "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "last": -1, "最后": -1}


def prompt() -> str:
    """当前用的 Intake 提示词（用哪一版见 prompts.py：defaults.json，或者环境变量 COPILOT_PROMPT_INTAKE）"""
    return prompts.load("intake").text


def is_english(text: str) -> bool:
    letters = sum(ch.isascii() and ch.isalpha() for ch in text)
    han = sum("一" <= ch <= "鿿" for ch in text)
    return letters > 0 and han == 0


# 后半是粤语（香港）的说法：系、啱、冇错、得
YES_WORDS = r"是的|是啊|是滴|是|对的|对呀|对啊|对|没错|没问题|确认|嗯嗯|嗯|好的|好|可以|行|就这天|就是|yes|yeah|yep|yup|correct|right|ok|okay|sure|exactly|系呀|系啊|系|啱啊|啱|冇错|得"


def yes(text: str) -> bool:
    """“是的”“嗯对”“对的没错”“yes, correct”：整句只由表示肯定的词组成"""
    words = r"(?:" + YES_WORDS + r")"
    return bool(re.fullmatch(r"\s*" + words + r"(?:[\s,，、]*" + words + r")*[\s。.!！~呀啊吧呢]*", normalize(text), re.I))


# 开头是否定才算：单独一个“不”要后面跟着标点或者到头（“不错”是夸），英文要是整个词（“nice”“now”“November”不是 no）
NO_START = re.compile(r"\s*(?:不是|不对|错了|否|不(?=[，,。.!！\s]|$)|(?:no|nope|n|not really|wrong)\b)", re.I)


def no(text: str) -> bool:
    return bool(NO_START.match(text)) and not yes(text)


def attraction_park(span: str) -> str | None:
    """这个叫法正好是某个景点的名字（“angels landing”“天使降临”）：返回它所在的公园"""
    core = normalize(span).lower().strip(" .,?!，。？")
    if len(core) < 2:
        return None
    for item in catalog.attractions():
        if core in (normalize(item["nameEn"]).lower(), normalize(item["nameZh"]).lower()):
            return item["park"]
    return None


# “wherever's closest”“the nearest one”“离得最近的”：选项是按远近排的（机场按开车时间），选第一个
CLOSEST = re.compile(r"closest|nearest|最近的|离.{0,6}最近", re.I)


def pick_option(text: str, options: list[dict]) -> dict | None:
    """“2”“第二种”“我选第2个”“选适中”“the second one” → 对应的选项；对不上是 None"""
    stripped = normalize(text).lower()
    if CLOSEST.search(stripped) and options and any(len(str(option.get("en", ""))) and "(" in str(option.get("en", "")) for option in options):
        return options[0]
    match = re.search(r"(?:第|选|^|\s)(\d)(?:个|种|项|号)?(?:\b|$)", stripped) or re.search(r"第\s*(\d)", stripped)
    index = None
    if match:
        index = int(match.group(1))
    elif re.search(r"最后(?:一|那)?(?:个|种|项|号)?", stripped):
        index = -1
    else:
        for word, number in ORDINALS.items():
            if re.search(r"第" + word + r"(个|种|项|号)?", stripped) or re.search(r"\b" + word + r"\b", stripped) and word.isascii():
                index = number
                break
    if index is not None:
        if index == -1:
            return options[-1]
        if 1 <= index <= len(options):
            return options[index - 1]
    for option in options:
        for label in (option.get("zh"), option.get("en"), option.get("value")):
            if isinstance(label, str) and normalize(label).lower() in stripped:
                return option
    # 反过来：“缅因那个”“俄勒冈的”——去掉“那个”“的”“选”这类虚词，剩下的只出现在一个选项里就选它
    core = re.sub(r"那个|这个|那一个|的|吧|我|选|要|是|就|呢|啊|one|the|please", "", stripped).strip(" ，,。.")
    if len(core) >= 2:
        matches = [option for option in options if core in normalize(str(option.get("zh", "")) + " " + str(option.get("en", ""))).lower()]
        if len(matches) == 1:
            return matches[0]
    return None


# 公园里常说的地形（海边、雨林、山脊……）：公园已经认出来时，这些是园里的地方，不是另一座公园
LANDFORM = re.compile(
    r"^(the )?(coast(line)?|beach(es)?|rain ?forests?|forests?|lakes?|rivers?|canyons?|valleys?|ridges?|falls|waterfalls?|mountains?|peaks?|"
    r"hot springs?|geysers?|glaciers?|dunes?|caves?|trails?|海边|海岸|海滩|雨林|森林|湖|河|峡谷|山谷|山脊|瀑布|山|雪山|温泉|间歇泉|冰川|沙丘|洞穴|步道)$"
)


def place_in_parks(span: str, codes: list[str]) -> bool:
    """这个叫法是不是已经认出的公园里的地方：景点、片区的名字，或者泛指的地形"""
    text = normalize(span).lower().strip(" .,，。")
    if not text:
        return False
    if LANDFORM.match(text):
        return True
    bare = re.sub(r"^the ", "", text)
    for row in catalog.attractions():
        if row["park"] not in codes:
            continue
        names = [row.get("nameEn"), row.get("nameZh"), (row.get("area") or "").replace("-", " ")]
        names += [part.strip() for part in (row.get("areaZh") or "").split("/")]
        if any(name and normalize(name).lower() == bare for name in names):
            return True
    return False


@dataclass
class Field:
    value: Any = None
    source: str | None = None
    evidence: str | None = None


@dataclass
class Turn:
    status: str  # "needs_input" | "ready" | "unsupported"
    question: dict | None
    request: dict | None
    notices: list[str]
    trace: dict


@dataclass
class Intake:
    """一次对话的状态。reference 是“今天”（用户那边的日期），评测时固定"""
    provider: Provider
    reference: dt.date
    language: str | None = None
    parks: Field = field(default_factory=Field)
    date: DateParts | None = None
    date_evidence: str | None = None
    start_date: Field = field(default_factory=Field)
    month: Field = field(default_factory=Field)
    days: Field = field(default_factory=Field)
    origin: Field = field(default_factory=Field)
    destination: Field = field(default_factory=Field)
    pace: Field = field(default_factory=Field)
    lodging: Field = field(default_factory=Field)
    party: dict = field(default_factory=dict)
    party_evidence: list[str] = field(default_factory=list)
    preferences: dict = field(default_factory=dict)
    pending: dict | None = None
    rejected_dates: set[str] = field(default_factory=set)
    asked_pace: bool = False
    unsupported: list[str] = field(default_factory=list)
    history: list[str] = field(default_factory=list)
    # 这一轮自己定下来的事，回复时先说一句（“按 2026 年 10 月 19 日出发排”）
    notes: list[str] = field(default_factory=list)
    # 这一轮没当成公园的叫法（“冰川点”里的“冰川”），写进 trace
    ignored: list[dict] = field(default_factory=list)
    # 上一句问的是什么（days / party / ...）：只回一个数字（“5”）时按它读
    asked: str | None = None

    # ---------- 对外 ----------
    def step(self, message: str) -> Turn:
        self.history.append(message)
        self._message = message
        if self.language is None:
            self.language = "en" if is_english(message) else "zh"
        trace: dict[str, Any] = {"prompt": prompts.load("intake").id, "model_called": False}
        notices: list[str] = []
        self.unsupported = []
        handled = self._answer_pending(message, notices)
        trace["route"] = handled or "extraction"
        trace["absorbed"] = handled not in (None, "partial")
        if handled in (None, "partial"):
            try:
                completion = self.provider.complete_json("intake", prompt(), message, EXTRACTION_SCHEMA)
                trace.update(model_called=True, model=completion.model, latency_ms=completion.latency_ms, model_output=completion.data)
                kept, dropped = self._grounded(completion.data, message)
            except ProviderError as error:
                # 所有模型都出错（额度用完、没网、本机模型也没开）：这句话只靠规则读（天数、日期、公园名），缺的照样追问，
                # 不让整轮对话报错（10-20 故障测试发现的）
                trace.update(model_called=True, model_error=str(error)[:200])
                kept, dropped = self._grounded({}, message)[0], []
            trace["dropped_spans"] = dropped
            had_days = self.days.value
            self._absorb(kept, message)
            trace["rule_filled"] = self._rule_fill(message, had_days)
            # 这句话里有没有读到任何条件（没有的话多半是在提问）
            trace["absorbed"] = trace["absorbed"] or bool(trace["rule_filled"]) or any(kept.values())
            if self.ignored:
                trace["ignored_parks"], self.ignored = self.ignored, []
        notices.extend(self.notes)
        self.notes = []
        return self._render(notices, trace)

    def request(self) -> dict:
        """当前状态对应的 TripRequest（ready 时才完整）"""
        request: dict[str, Any] = {"contract": "trip-request/v1", "parks": self.parks.value, "days": self.days.value}
        provenance: dict[str, dict] = {}
        if self.start_date.value:
            request["startDate"] = self.start_date.value
            provenance["startDate"] = self._source(self.start_date)
        elif self.month.value:
            request["month"] = self.month.value
            provenance["month"] = self._source(self.month)
        request["origin"] = self.origin.value
        if self.destination.value and self.destination.value != self.origin.value:
            request["destination"] = self.destination.value
            provenance["destination"] = self._source(self.destination)
        request["pace"] = self.pace.value or "normal"
        provenance["pace"] = self._source(self.pace) if self.pace.value else {"source": "default"}
        if self.lodging.value:
            request["lodgingPref"] = self.lodging.value
            provenance["lodgingPref"] = self._source(self.lodging)
        if self.party:
            request["party"] = dict(self.party)
            provenance["party"] = {"source": "user", "evidence": "；".join(self.party_evidence)[:200]}
        for name in ("parks", "days", "origin"):
            provenance[name] = self._source(getattr(self, name))
        request["provenance"] = provenance
        return request

    # ---------- 回答上一句的追问（不调模型） ----------
    def _answer_pending(self, message: str, notices: list[str]) -> str | None:
        pending = self.pending
        if not pending:
            return None
        kind = pending["kind"]
        if kind == "confirm_park":
            if yes(message):
                codes = [*(self.parks.value or []), *[c for c in [pending["code"]] if c not in (self.parks.value or [])]]
                self.parks = Field(self._order_parks(codes[:catalog.max_trip_parks()]), "user_confirmation", f"{pending['said']}；{message.strip()}")
                self.pending = None
                return "confirm_park"
            if no(message):
                self.pending = None
                self.notes.append(f"好，“{pending['said']}”不算进去。" if self.language != "en" else f"OK, leaving out “{pending['said']}”.")
                return "reject_park" if re.fullmatch(r"\s*(不是|不对|不|no|nope)[。.!！\s]*", message, re.I) else "partial"
            self.pending = None
            return None
        if kind == "confirm_date":
            proposed = pending["date"]
            year = self._year_in(message)
            if year is not None:
                return self._set_year(year, message)
            if yes(message):
                self.start_date = Field(proposed, "user_confirmation", self.date_evidence)
                self.pending = None
                return "confirm_date"
            if no(message):
                self.rejected_dates.add(proposed)
                self.pending = {"kind": "ask_year", "month": pending["month"], "day": pending["day"]}
                # 只说“不是”就问哪一年；同一句里还说了别的（“不是，是 8 月 3 日”）就接着读
                return "reject_date" if re.fullmatch(r"\s*(不是|不对|no|nope)[。.!！\s]*", message, re.I) else "partial"
            return None
        if kind == "ask_year":
            year = self._year_in(message)
            if year is not None:
                return self._set_year(year, message)
            # 没有候选日期时，单说“是的”不确认任何东西（V3 会确认已经被否定的那个）
            return "ignored_yes" if yes(message) else None
        if kind == "choose" and pending.get("target") == "parks":
            named = [code for code, _ in catalog.find_all(message, catalog.parks())]
            if len(named) >= 2:
                self.parks = Field(self._order_parks(named[:catalog.max_trip_parks()]), "user_confirmation", message.strip())
                self.pending = None
                for part in catalog.unknown_parts(message, catalog.parks()):
                    if self._suggest(part, named):
                        break
                return "choice"
        if kind == "choose":
            option = pick_option(message, pending["options"])
            if option is None and pending["target"] in ("origin", "destination"):
                # 问的是机场：直接按机场目录认（“卡利斯佩尔”“SLC”），不用模型
                hits = catalog.find_all(message, catalog.airports())
                if len(hits) == 1:
                    option = {"value": hits[0][0]}
            if option is None:
                return None
            self.pending = None
            target = pending["target"]
            if target == "pace":
                if option["value"] == "default":
                    self.pace = Field("normal", "default")
                    notices.append("先按适中的节奏排一版，之后可以改。" if self.language == "zh" else "I'll start with a balanced pace; you can change it later.")
                else:
                    self.pace = Field(option["value"], "user_confirmation", message.strip())
            elif target in ("origin", "destination"):
                setattr(self, target, Field({"airport": option["value"]}, "user_confirmation", message.strip()))
                # “好吧，那就帮我排优胜美地2天，从旧金山出发，轻松一点”：回答了机场，同一句还给了天数、节奏，接着读
                # （12-06 难的长对话 H06：以前认出 SFO 就不调模型，天数、节奏都丢了）
                if MORE_CONDITIONS.search(normalize(message)):
                    return "partial"
            elif target == "days":
                self.days = Field(option["value"], "user_confirmation", message.strip())
            elif target == "parks":
                self.parks = Field(option["value"], "user_confirmation", message.strip())
                # “那就去奥林匹克吧，2027年7月10日从西雅图出发……”：选了公园，同一句还给了别的条件，接着读
                label = option.get("zh") or ""
                if len(normalize(message)) > len(label) + 6:
                    return "partial"
            return "choice"
        return None

    def _year_in(self, message: str) -> int | None:
        text = normalize(message)
        if re.search(r"\d{1,2}\s*月|\d{1,2}\s*[日号]", text):
            return None
        years = re.findall(r"(?<!\d)(20\d{2})(?!\d)", text)
        if len(years) == 1:
            return int(years[0])
        for word, offset in (("今年", 0), ("明年", 1), ("后年", 2), ("this year", 0), ("next year", 1)):
            if word in text.lower():
                return self.reference.year + offset
        return None

    def _set_year(self, year: int, message: str) -> str:
        month, day = self.pending["month"], self.pending["day"]
        try:
            date = dt.date(year, month, day)
        except ValueError:
            self.pending = {"kind": "ask_year", "month": month, "day": day, "error": f"{year} 年没有 {month} 月 {day} 日"}
            return "bad_year"
        self.start_date = Field(date.isoformat(), "user_confirmation", f"{self.date_evidence}；{message.strip()}")
        self.date = DateParts(year, month, day)
        self.pending = None
        return "year"

    # ---------- 读模型摘出的片段 ----------
    def _grounded(self, raw: Any, message: str) -> tuple[dict, list[dict]]:
        """只留确实在这条消息里的片段（规范化后逐字比较）；不在的丢掉，记下来"""
        kept: dict[str, Any] = {key: [] for key in LIST_FIELDS} | {key: None for key in TEXT_FIELDS}
        dropped: list[dict] = []
        if not isinstance(raw, dict):
            return kept, [{"field": "*", "reason": "invalid_shape"}]
        for key in FIELDS:
            value = raw.get(key)
            values = value if isinstance(value, list) else ([] if value in (None, "") else [value])
            good = []
            for span in values:
                if isinstance(span, str) and contains(message, span):
                    good.append(span)
                else:
                    dropped.append({"field": key, "span": span, "reason": "not_in_message"})
            kept[key] = good if key in LIST_FIELDS else (good[0] if good else None)
        return kept, dropped

    def _absorb(self, kept: dict, message: str) -> None:
        group = group_parks(message)
        if group:
            # 按片区、州说的一组公园（“西雅图附近的三个国家公园都玩”）：按网站的片区和州换成具体的公园
            self.parks = Field(self._order_parks(group[1]), "user", group[0])
            table = catalog.parks()
            if self.language == "en":
                self.notes.append(f"Going by the site's regions, that's {', '.join(table[code].name_en for code in self.parks.value)}.")
            else:
                self.notes.append(f"“{group[0]}”按网站的片区算是{'、'.join(table[code].name_zh for code in self.parks.value)}这 {len(self.parks.value)} 座。")
        elif (mention := group_mention(message, limit=9)) and not self.parks.value and not catalog.find_all(message, catalog.parks()):
            # “我想去西雅图附近的国家公园玩”“我想去加州的”“go to California”：按网站的片区、州列出来，问去哪几座（以前当成“没收录”；
            # 11-23 以前只认 4 座以内的片区，加州 8 座认不出来，只会再问一遍“想去哪座国家公园”）
            name, members = mention
            table = catalog.parks()
            zh = self.language != "en"
            names = [table[code].name_zh if zh else table[code].name_en for code in members]
            if len(members) == 1:
                self.parks = Field(list(members), "user", name)
                self.notes.append(f"“{name}”的国家公园是{names[0]}。" if zh else f"That's {names[0]}.")
            else:
                together = len(members) <= catalog.max_trip_parks() and catalog.one_trip(list(members))
                self.pending = {"kind": "choose", "target": "parks",
                                "text": (f"“{name}”有{'、'.join(names)}这 {len(members)} 座，想去哪几座？" + ("都去也可以。" if together else "可以选一座，或者说几座顺路的。") if zh else
                                         f"Around there the site covers {', '.join(names)}. Which would you like?" + (" All of them is fine too." if together else " Pick one, or name a few close together.")),
                                "options": [{"value": [code], "zh": table[code].name_zh, "en": table[code].name_en} for code in members]
                                           + ([{"value": list(members), "zh": "都去", "en": "All of them"}] if together else [])}
        elif kept["parks"]:
            self._read_parks(kept["parks"], message)
        range_days = self._read_dates(kept["dates"], message) if kept["dates"] else None
        # 模型常把“三天”“一周”“five days”放进 dates 而不是 duration：天数从哪个片段读到都算
        stated = None
        for span in ([kept["duration"]] if kept["duration"] else []) + kept["dates"]:
            days = parse_days(span)
            if days is not None:
                stated = Field(days, "user", span)
                break
        if stated and range_days and stated.value != range_days:
            # “6月1日到6月5日”是 5 天，又说“玩三天”：不替用户选，问按哪个
            self.days = Field()
            self.pending = {"kind": "choose", "target": "days", "options": [
                {"value": range_days, "zh": f"{range_days} 天（按日期算）", "en": f"{range_days} days (from the dates)"},
                {"value": stated.value, "zh": f"{stated.value} 天", "en": f"{stated.value} days"},
            ]}
        elif stated:
            self.days = stated
        elif range_days:
            self.days = Field(range_days, "user", normalize(" ".join(kept["dates"])))
        for role in ("origin", "destination"):
            if kept[role]:
                self._read_place(role, kept[role])
        for span in kept["party"]:
            self._read_party(span)
        for span in kept["preferences"]:
            self._read_preference(span)
        if not self.pace.value:
            # 模型把节奏放进了同行的人（“packed”进了 party，10-28 holdout-v2）：节奏的说法在哪个片段里都算
            for span in kept["party"]:
                self._read_preference(span)

    def _rule_fill(self, message: str, had_days) -> list[str]:
        """模型漏掉、但原话里写得毫不含糊的条件，用规则补上（小模型常漏“玩4天”）。
        只补天数：整句话里“N天 / N日”“N晚 / N夜”“一周”各最多一处（“5天4晚”“四日三夜”可以，“30天……3天”不补）。
        补了的写进 trace，评测时和模型的成绩分开算"""
        filled = []
        text = normalize(message)
        if not self.party.get("seniors") and SENIOR_AGE.search(text):
            self.party["seniors"] = True
            self.party_evidence.append(SENIOR_AGE.search(text).group(0))
            filled.append("party")
        for key, pattern in PARTY_GEAR:
            if not self.party.get(key) and (match := pattern.search(text)) and not NO_GEAR.search(text):
                self.party[key] = True
                self.party_evidence.append(match.group(0))
                if "party" not in filled:
                    filled.append("party")
        if not self.pace.value and (hint := PACE_HINT.search(text)):
            self._read_preference(hint.group(0))
            if self.pace.value:
                filled.append("pace")
        # “不对，是7月不是6月”“改成8月”：只定了月份时改口，模型常一个片段都不摘（12-06 难的长对话 H02，Qwen3.5）
        if self.month.value and not self.start_date.value and (fix := MONTH_FIX.search(normalize(message))):
            month = zh_number(fix.group(1) or fix.group(2))
            if month and 1 <= month <= 12 and month != self.month.value:
                self._read_dates([f"{month}月"], message)
                if self.month.value == month:
                    filled.append("month")
        # 刚问了“玩几天”“孩子几岁”，只回了一个数（“5”“五”“five”）
        bare = re.fullmatch(r"\s*(\d{1,2}|" + ZH_NUMBER + "|" + "|".join(EN_NUMBERS) + r")\s*[。.!！~]?\s*", normalize(message), re.I)
        if bare and self.asked == "days" and self.days.value is None and (days := zh_number(bare.group(1))):
            self.days = Field(days, "user", message.strip())
            filled.append("days")
        elif bare and self.asked == "party" and "youngestKid" not in self.party:
            self._read_party(f"{bare.group(1)}岁")
            filled.append("party")
        if self.days.value is None and had_days is None:
            days = parse_days(message)
            text = normalize(message)
            nights = [m.group(0) for m in DAYS_RE.finditer(text) if re.search(r"晚|夜|night", m.group(2), re.I)]
            day_like = [m.group(0) for m in DAYS_RE.finditer(text) if m.group(0) not in nights] + [m.group(0) for m in DAYS_RI.finditer(text)]
            weeks = [m.group(0) for m in WEEK_RE.finditer(text)]
            if days is not None and len(day_like) <= 1 and len(nights) <= 1 and len(weeks) <= 1 and (day_like or nights or weeks):
                self.days = Field(days, "user", (day_like or nights or weeks)[0])
                filled.append("days")
        # 日期：模型没摘到、原话里有“明天”“这周六”“19号”这种说法
        if not self.start_date.value and not self.month.value and not (self.date and self.date.month) and self.pending is None:
            if not parse_date_spans([message])[0] and self._read_relative_date(message):
                filled.append("date")
        # “下周四到、周日晚上飞回去”：出发日认出来了，天数按后一个星期几算
        if self.days.value is None and self.start_date.value and (span := weekday_range(message, self.reference)):
            start, days = span
            if start.isoformat() == self.start_date.value:
                self.days = Field(days, "user", message.strip())
                filled.append("days")
        # 出发地：模型没摘、原话里只提到一个机场（叫法不在公园名里，“West Yellowstone”不算）。
        # 刚问过出发地就交给追问那边，“进…出…”两个机场的不猜，只说了回程的（“玩完从盐湖城飞回去”）不猜
        if self.origin.source is None and self.destination.source is None and self.pending is None:
            parks_said = [normalize(alias).lower() for _, alias in catalog.find_all(message, catalog.parks())]
            hits = [(code, alias) for code, alias in catalog.find_all(message, catalog.airports())
                    if not any(normalize(alias).lower() in said for said in parks_said)]
            if len({code for code, _ in hits}) == 1:
                self.origin = Field({"airport": hits[0][0]}, "user", hits[0][1])
                filled.append("origin")
        # 公园名：模型一个都没摘、而整句话里能按目录认出公园的（9B 常漏“黄石”“大峡谷”），按目录补
        if not self.parks.value and not self.unsupported:
            hits = self._park_hits(message, message)
            if hits:
                self.parks = Field(self._order_parks([code for code, _ in hits][:catalog.max_trip_parks()]), "user", "、".join(alias for _, alias in hits))
                filled.append("parks")
        return filled

    def _suggest(self, said: str, known: list[str]) -> bool:
        """没认出来的叫法像某座公园（打错字、记错名字）：先不替用户定，反问一句；像的已经在里面了就不问"""
        match = catalog.similar(said, catalog.parks())
        if not match or match[0] in known or self.pending:
            return False
        # 说的是一个景点（“angels landing”像 Channel Islands，11-27 口语英文实测反问了“是不是海峡群岛”）：不是打错的公园
        if attraction_park(said):
            return False
        self.pending = {"kind": "confirm_park", "code": match[0], "said": said.strip()}
        return True

    def _park_hits(self, text: str, message: str) -> list[tuple[str, str]]:
        """认出的公园；叫法只是别的公园里某个地方名字的一部分的（“冰川点”里的“冰川”）不算，记下来"""
        hits = []
        for code, alias in catalog.find_all(text, catalog.parks()):
            place = inside_place_name(alias, code, message)
            if place:
                self.ignored.append({"park": code, "alias": alias, "place": place})
            else:
                hits.append((code, alias))
        return hits

    def _read_parks(self, spans: list[str], message: str) -> None:
        table = catalog.parks()
        codes: list[str] = []
        unknown: list[str] = []
        for span in spans:
            found = [code for code, _ in self._park_hits(span, message)]
            codes.extend(code for code in found if code not in codes)
            # 每个片段自己看：以前前面认出了公园，后面没认出来的（“奥林匹亚”）就悄悄丢了
            # 认出来了、但其实是别的地方名字的一部分（“冰川点”里的“冰川”）不算没认出来
            if catalog.leftover(span, table) and not found and not catalog.find_all(span, table):
                unknown.append(span)
        for span in unknown:
            if codes and place_in_parks(span, codes):
                # 模型把公园里的地方当成了公园（11-22 Gemini：“Keep the coast, the rainforest and Hurricane Ridge on separate days”
                # 把 the coast、the rainforest、Hurricane Ridge 放进了公园，再把 the rainforest 当成石化林反问）：公园已经认出来了，悄悄跳过
                continue
            home = attraction_park(span)
            if home:
                # 模型把景点放进了公园（“do i need a permit for angels landing”，11-27 口语英文：先是反问“是不是海峡群岛”，
                # 改了以后又说“没收录 angels landing”）：按这个景点所在的公园算
                if home not in codes:
                    codes.append(home)
                continue
            if catalog.find_all(span, catalog.airports()):
                # 模型把城市放进了公园（“2027年4月10日纳什维尔进出，猛犸洞2天”）：是机场城市，出发地还没有就当出发地
                if self.origin.value is None:
                    self._read_place("origin", span)
                continue
            if not self._suggest(span, codes):
                if codes:
                    self.notes.append(f"没认出“{span}”，先没算进去。" if self.language != "en" else f"I didn't recognize “{span}”, so I left it out.")
                else:
                    self.unsupported.append(span)
        dropped = self._dropped_parks(message)
        if self.parks.value and dropped:
            # “算了布莱斯不去了，换成大峡谷”：原来的去掉说不去的、加上新说的，别的（锡安）留着（12-06 难的长对话 H01：以前只剩大峡谷）
            kept = [code for code in self.parks.value if code not in dropped]
            codes = [*kept, *(code for code in codes if code not in dropped and code not in kept)]
            if not codes:
                return
        elif not codes:
            return
        elif self.parks.value and (ADD_PARK.search(message) or ADD_BACK.search(message)):
            codes = [*self.parks.value, *(code for code in codes if code not in self.parks.value)]
        codes = codes[:catalog.max_trip_parks()]
        self.parks = Field(self._order_parks(codes), "user", "、".join(spans))

    @staticmethod
    def _dropped_parks(message: str) -> set[str]:
        """这句话里说不去了的公园（“布莱斯不去了”“去掉布莱斯”“把布莱斯换成大峡谷”）"""
        text = normalize(message)
        dropped = set()
        for code, alias in catalog.find_all(message, catalog.parks()):
            at = text.lower().find(normalize(alias).lower())
            if at < 0:
                continue
            if DROP_BEFORE.search(text[max(0, at - 8):at]) or DROP_AFTER.search(text[at + len(normalize(alias)):]):
                dropped.add(code)
        return dropped

    @staticmethod
    def _order_parks(codes: list[str]) -> list[str]:
        """按用户说的顺序；第一座连不上其余几座、换一座能都连上的，换那一座打头（先后怎么走由行程引擎按车程排）"""
        if catalog.one_trip(codes):
            return codes
        for main in codes:
            ordered = [main] + [code for code in codes if code != main]
            if catalog.one_trip(ordered):
                return ordered
        return codes  # 凑不到一起：留给 _render 问

    def _read_relative_date(self, text: str, source: str = "user") -> bool:
        """“明天”“这周六”“19号”“下个月5号”：按“今天”算出具体日期，直接定下来（不再问年份）"""
        hit = relative_date(text, self.reference)
        if hit is None:
            return False
        date, said = hit
        if self._inside_trip(date):
            return False
        unchanged = self.start_date.value == date.isoformat()
        self.date = DateParts(date.year, date.month, date.day)
        self.date_evidence = said
        self.start_date = Field(date.isoformat(), source, said)
        self.month = Field()
        if not unchanged:  # 又说了一遍同一天（“19号早上几点出发”）就不再报一次
            self.notes.append(self._date_note(date, said))
        return True

    def _inside_trip(self, date: dt.date) -> bool:
        """已经定了出发日和天数，这句说到的日子落在这趟里面、又没说要改出发日（“周六我想睡个懒觉，10点以后再出门”）：
        说的是行程里的某一天，不是新的出发日（12-06 难的长对话 H07：以前把出发日改成了周六，排成 1 天）"""
        message = getattr(self, "_message", "") or ""
        if not (self.start_date.value and self.days.value) or MOVE_START.search(message) or not DAY_ACTIVITY.search(message):
            return False
        start = dt.date.fromisoformat(self.start_date.value)
        return start < date < start + dt.timedelta(days=self.days.value)

    def _assumed_year(self, month: int, day: int) -> int | None:
        """没说年份的月日：今年还没到的就是今年；今年已经过了两个月以上的就是明年（“1月5日”在 10 月说，就是明年）。
        刚过去不久的（今天 10 月 18 日说“10 月 15 日”）可能是说错了，返回 None，让对话去确认"""
        candidate = next_occurrence(month, day, self.reference)
        if candidate is None:
            return None
        if candidate.year == self.reference.year:
            return candidate.year
        try:
            passed = (self.reference - dt.date(self.reference.year, month, day)).days
        except ValueError:  # 2 月 29 日
            return None
        return candidate.year if passed > 60 else None

    def _date_note(self, date: dt.date, said: str | None) -> str:
        if self.language == "en":
            return f"I'll plan from {calendar_name(date.month)} {date.day}, {date.year}" + (f" ({said})." if said else ".")
        weekday = "一二三四五六日"[date.weekday()]
        return f"按 {date.year} 年 {date.month} 月 {date.day} 日（周{weekday}）出发排" + (f"，就是你说的“{said}”。" if said else "。")

    def _read_dates(self, spans: list[str], message: str) -> int | None:
        """读日期；返回日期范围算出来的天数（“6月1日到6月5日”是 5），没有范围是 None"""
        # 写了年份的节日先换成具体日子（“over thanksgiving 2026”）。
        # “early Oct 2027 starting the 4th”：说了月份，日子另外写成“the 4th”（11-27 口语英文，原来排成了 10 月 15 日）
        nth = re.search(r"\b(?:on |starting |from )?the (\d{1,2})(?:st|nd|rd|th)\b(?! of)", normalize(" ".join([*spans, message])), re.I)
        spans = [expand_date_words(normalize(span), self.reference) for span in spans]
        found, _ = parse_date_spans(spans)
        joined = normalize(" ".join(spans))
        if nth and len(found) == 1 and found[0].month is not None and found[0].day is None and 1 <= int(nth.group(1)) <= 31:
            found[0].day = int(nth.group(1))
        if not found and self._read_relative_date(joined):
            return None
        if not found:
            # “下个月”“next month”：按 reference 算出是几月（只给月份）
            month = relative_month(joined, self.reference)
            if month is not None:
                self.date, self.date_evidence, self.start_date = DateParts(month=month), joined, Field()
                self.month = Field(month, "user", joined)
            return None
        range_days = None
        if len(found) == 1 and found[0].month is not None and found[0].day is not None:
            same = SAME_MONTH_RANGE.search(joined)
            if same and int(same.group(1)) == found[0].day:
                if found[0].year is None and found[0].relative_year is None:
                    # “June 3-7 2027”：年份写在范围后面，日期片段里没读到（10-28 holdout-v2 发现的，以前按推断的年份碰巧对）
                    years = set(re.findall(r"(?<!\d)(20\d{2})(?!\d)", joined))
                    if len(years) == 1:
                        found[0].year = int(years.pop())
                found.append(DateParts(found[0].year, found[0].month, int(same.group(2)), found[0].relative_year))
        if len(found) >= 2 and found[0].month is not None:
            range_days = date_range_days(joined, found[0], found[1], self.reference)
        parts = merge(self.date, found[0])
        self.date = parts
        self.date_evidence = joined
        self.start_date = Field()
        self.month = Field()
        year = parts.resolved_year(self.reference)
        assumed = False
        if parts.month is not None and parts.day is not None and year is None:
            year = self._assumed_year(parts.month, parts.day)
            assumed = year is not None
            if assumed:
                self.notes.append(self._date_note(dt.date(year, parts.month, parts.day), None))
        if parts.month is not None and parts.day is not None:
            if year is not None:
                try:
                    start = dt.date(year, parts.month, parts.day)
                    # “6月15日到盐湖城，第二天开始玩”：从第二天算
                    if re.search(r"第二天开始|次日开始|第二天才开始|next day|the day after", normalize(message), re.I):
                        start += dt.timedelta(days=1)
                    if start < self.reference:
                        # “2026年10月1日”在 10 月 16 日说：已经过去了，排出来也没法去（10-28 holdout-v2 发现以前照排）
                        self.pending = {"kind": "bad_date", "text": f"{start.year} 年 {start.month} 月 {start.day} 日已经过了",
                                        "en": f"{calendar_name(start.month)} {start.day}, {start.year} has already passed."}
                        return range_days
                    # 年份是按“今天”推断的（用户只说了月日）：记成 inferred
                    self.start_date = Field(start.isoformat(), "inferred" if assumed else "user", joined)
                except ValueError:
                    self.pending = {"kind": "bad_date", "text": f"{year} 年没有 {parts.month} 月 {parts.day} 日"}
        elif parts.month is not None:
            # 只有月份：契约只收“最近的那个月”。说了年份、又不是最近的那个月，就要问具体日期
            nearest = self.reference.year + (1 if parts.month < self.reference.month else 0)
            if year is None or year == nearest:
                self.month = Field(parts.month, "user", joined)
        return range_days

    def _read_place(self, role: str, span: str) -> None:
        # “flying in from wherever's closest”“离得最近的机场”：用这座公园的第一个常用机场（按开车时间排的）
        if CLOSEST.search(normalize(span)) and self.parks.value:
            airports = catalog.parks()[self.parks.value[0]].airports
            if airports:
                setattr(self, role, Field({"airport": airports[0]}, "user", span))
                return
        hits = catalog.find_all(span, catalog.airports())
        if len(hits) == 1:
            setattr(self, role, Field({"airport": hits[0][0]}, "user", span))
        elif len(hits) > 1:
            # 记在字段上：这一轮没答清楚，下一轮接着问，不会悄悄变成“没有回程地”（之前会）
            setattr(self, role, Field([code for code, _ in hits], "ambiguous", span))
        else:
            setattr(self, role, Field(None, "unknown", span))

    def _read_party(self, span: str) -> None:
        text = normalize(span)
        negated = re.search(r"不带|没有|不跟|唔带|冇带|冇|唔跟|without|\bno\b", text, re.I)
        # 阿爸、阿妈、老豆、两老、公公、婆婆是香港、新马常见的叫法
        if re.search(r"老人|爸妈|父母|长辈|爷爷|奶奶|外公|外婆|老爸|老妈|阿爸|阿妈|老豆|两老|公公|婆婆|阿嫲|阿公|阿婆|senior|elderly|parents|grand(?:parents?|ma|pa|mother|father)|granny", text, re.I):
            self.party["seniors"] = not negated
        from .dates import EN_NUMBERS, zh_number
        words = "|".join(sorted(EN_NUMBERS, key=len, reverse=True))
        ages = re.findall(r"(\d{1,2}|[一二两三四五六七八九十]+|" + words + r")\s*(?:岁|周岁|-? ?(?:years?|yrs?)-? ?olds?|y/?o\b)", text, re.I)
        # “kids (4 and 7)”“two kids, 4 & 7”“my 4 and 7 year olds”（11-27 口语英文：原来只认“4 years old”，又问了一遍几岁，排的时候孩子也丢了）
        not_age = r"(?!\s*(?:days?|nights?|weeks?|hours?|hrs?|miles?|mi\b|km|am\b|pm\b|天|晚|号|日))"
        for group in re.finditer(r"(?:kids?|children|boys?|girls?|sons?|daughters?|little ones)\s*[(,:]?\s*((?:\d{1,2})(?:\s*(?:,|and|&|/)\s*\d{1,2})*)" + not_age + r"\s*(?:y/?o|yrs?|years?(?: old)?)?\s*\)?", text, re.I):
            ages += re.findall(r"\d{1,2}", group.group(1))
        for group in re.finditer(r"(\d{1,2})\s*(?:,|and|&)\s*(\d{1,2})\s*-? ?(?:years?|yrs?|y/?o)", text, re.I):
            ages += [group.group(1), group.group(2)]
        for group in re.finditer(r"\b(?:aged?|ages)\s+((?:\d{1,2}|" + words + r")(?:\s*(?:,|and|&|or)\s*(?:\d{1,2}|" + words + r"))*)", text, re.I):
            ages += re.findall(r"\d{1,2}|" + words, group.group(1), re.I)
        values = [value for value in (zh_number(token) for token in ages) if value is not None and 0 <= value <= 17]
        if values:
            self.party["youngestKid"] = min(min(values), self.party.get("youngestKid", 99))
            self.party.pop("_kidAgeUnknown", None)
        # “婴儿车”只说明带推车，不说明孩子多大
        # 香港说的 BB 是婴儿，BB车是婴儿车
        elif re.search(r"婴儿(?!车)|宝宝|(?<![a-z])bb(?![a-z]|车)|baby(?! ?(?:stroller|carrier))|infant", text, re.I) and not negated:
            self.party["youngestKid"] = 0
        elif re.search(r"toddler|幼儿", text, re.I) and not negated:
            self.party["youngestKid"] = min(2, self.party.get("youngestKid", 99))
        # 说了年龄就不再问几岁（“18岁的儿子”成年了，不算孩子，也不用问）
        age = bool(ages)
        if re.search(r"婴儿车|推车|bb车|stroller", text, re.I):
            self.party["stroller"] = not negated
        if re.search(r"轮椅|wheelchair", text, re.I):
            self.party["wheelchair"] = not negated
        if re.search(r"孩子|小孩|儿子|女儿|小朋友|细路|仔女|囝囝|囡囡|kids?|child|children|\bson\b|daughter", text, re.I) and "youngestKid" not in self.party and not negated and not age:
            self.party.setdefault("_kidAgeUnknown", True)
        self.party_evidence.append(span)

    def _read_preference(self, span: str) -> None:
        text = normalize(span)
        pace = None
        # 最慢一档：要说得很明白（越轻松越好、一天就去一两个地方）；只说“慢慢玩”“悠闲”“chill”还是轻松
        if re.search(r"越轻松越好|越悠闲越好|非常轻松|特别轻松|超级轻松|超轻松|最轻松|非常悠闲|特别悠闲|更悠闲|最悠闲|越慢越好|"
                     r"一天(只|就)?(去|玩|看)?(一两|两三|一)个(地方|景点)|每天(只|就)?(去|玩|看)?(一两|两三|一)个(地方|景点)|"
                     r"very (relaxed|slow|leisurely)|super (relaxed|chill|slow)|as slow as|slowest|one or two (places|stops|sights) a day", text, re.I):
            pace = "leisurely"
        # 后面是台湾、香港（粤语）、新马的说法：不要太赶、唔好太赶、唔想太攰（累）、休闲
        elif re.search(r"轻松|不要太累|不想太累|别安排太满|别排太满|少安排|慢慢|悠闲|悠哉|休闲|不要太赶|别太赶|不想赶|唔好太赶|唔想太赶|唔使赶|唔好太攰|唔想太攰|relax|easy|leisurely|chill|laid[- ]back|not too (busy|packed|crazy|intense|much)|nothing (too )?(crazy|intense)|low[- ]key", text, re.I):
            pace = "relaxed"
        elif re.search(r"适中|普通|一般就行|正常|中等|balanced|moderate|normal", text, re.I):
            pace = "normal"
        elif re.search(r"多看|紧凑|多去几个|尽量多|睇多啲|多睇|去多啲|see as much|packed|as many|go hard|hardcore|all[- ]out|full[- ]on|pack (it|them) in|cram", text, re.I):
            pace = "packed"
        if pace and not re.search(r"不想多看|别太紧凑", text):
            self.pace = Field(pace, "user", span)
        # “不住酒店”“我想全程都住airbnb，不住酒店”：说的是不住酒店，不能因为里面有“住酒店”就当成只住酒店
        no_hotel = re.search(r"不住酒店|不要酒店|别住酒店|不想住酒店|no hotels?\b", text, re.I)
        no_rental = re.search(r"不住民宿|不要民宿|别住民宿|不想住民宿|no airbnb|no (vacation )?rentals?", text, re.I)
        no_camp = re.search(r"不露营|不要露营|不住营地|no camping", text, re.I)
        if re.search(r"露营|住营地|camping|campground", text, re.I) and not no_camp:
            self.lodging = Field("camp", "user", span)
        elif no_rental or (re.search(r"只住酒店|住酒店|hotels? only|only hotels?|stay in hotels?", text, re.I) and not no_hotel):
            self.lodging = Field("hotel", "user", span)
        elif no_hotel or re.search(r"民宿|airbnb|vrbo|整套房子", text, re.I):
            self.lodging = Field("rental", "user", span)
        # 合同里还没有的偏好：记下来，Writer 照实说“这一版还不能单独按这个排”
        for key, pattern in (("lessWalking", r"少走路|不想走太多|走不动|less walking|not much walking"),
                             ("noEarlyStart", r"不想早起|不要早起|别太早|no early|sleep in"),
                             ("earlyStart", r"愿意早起|可以早起|不介意早起|early start"),
                             ("fewerHotelChanges", r"不想.*换酒店|少换酒店|fewer hotel changes|same hotel")):
            if re.search(pattern, text, re.I):
                self.preferences[key] = span

    # ---------- 下一句问什么 ----------
    def _render(self, notices: list[str], trace: dict) -> Turn:
        zh = self.language != "en"
        table = catalog.parks()
        question = self._special_pending(zh)
        if question is None and self.unsupported and not self.parks.value:
            names = "、".join(self.unsupported) if zh else ", ".join(self.unsupported)
            # 不写死座数（原来写着 52 座，网站 10-21 起已经是美国全部 64 座）
            text = (f"我这里还没有收录“{names}”。目前支持美国全部国家公园、加拿大落基山 3 座和羚羊峡谷、马蹄湾、纪念碑谷、波浪谷，想去其中哪里？也可以说州，比如“加州的国家公园”。"
                    if zh else f"I don't cover “{names}” yet. I can plan every U.S. national park, three in the Canadian Rockies, plus Antelope Canyon, Horseshoe Bend, Monument Valley, and The Wave. Which would you like? A state works too, like “parks in California”.")
            question = {"kind": "parks", "text": text}
        if question is None and not self.parks.value:
            question = {"kind": "parks", "text": "想去哪座国家公园？可以说几座顺路的。" if zh else "Which national park would you like to visit? A few nearby ones together is fine."}
        if question is None and self.parks.value and len(self.parks.value) > 1 and not catalog.one_trip(self.parks.value):
            names = [table[code].name_zh if zh else table[code].name_en for code in self.parks.value]
            question = {"kind": "choose", "target": "parks",
                        "text": ("这几座离得太远，开车一天到不了，排不进同一趟（" + "、".join(names) + "）。先排哪一座？") if zh else
                        ("These are more than a day's drive apart, too far for one trip (" + ", ".join(names) + "). Which one should I plan first?"),
                        "options": [{"value": [code], "zh": table[code].name_zh, "en": table[code].name_en} for code in self.parks.value]}
        if question is None and not self.start_date.value and not self.month.value:
            question = self._date_question(zh)
        if question is None and not self.days.value:
            question = {"kind": "days", "text": "这次一共玩几天？" if zh else "How many days do you have for the trip?"}
        if question is None and self.days.value and not 1 <= self.days.value <= MAX_DAYS:
            question = {"kind": "days", "text": f"一次最多排 {MAX_DAYS} 天，要不要缩短一点，或者分成两段？" if zh else f"I can plan up to {MAX_DAYS} days at a time. Could you shorten it, or split it into two trips?"}
            self.days = Field()
        for role in ("origin", "destination"):
            place = getattr(self, role)
            if question is None and place.source == "ambiguous":
                where = "" if role == "origin" else ("回程" if zh else "the return ")
                question = {"kind": "choose", "target": role,
                            "text": f"{where}“{place.evidence}”有好几个机场，是哪一个？" if zh else f"There are several airports for {where}“{place.evidence}”. Which one?",
                            "options": [self._airport_option(code) for code in place.value]}
        if question is None and not (isinstance(self.origin.value, dict) and "airport" in self.origin.value):
            question = self._origin_question(zh)
        if question is None and self.destination.source == "unknown":
            said = self.destination.evidence
            self.destination = Field()
            question = {"kind": "destination",
                        "text": f"回程的“{said}”不在我常用的机场里，从哪个机场飞走？" if zh else f"I don't know an airport for “{said}”. Which airport are you flying home from?"}
        if question is None and self.party.get("_kidAgeUnknown"):
            self.party.pop("_kidAgeUnknown")
            question = {"kind": "party", "text": "最小的孩子几岁？有的步道和导览有年龄限制。" if zh else "How old is the youngest child? Some trails and tours have age limits."}
        if question is None and not self.pace.value and not self.asked_pace and self._needs_easy_pace():
            # 带老人、轮椅、小小孩又没说节奏：直接按轻松排，少问一轮（11-05 仓库主人要的；想多看一些可以接着说）
            self.pace = Field("relaxed", "inferred", "；".join(self.party_evidence)[:200])
            notices.append("带着老人或小孩，先按轻松的节奏排（一天少排几个地方、多留休息），想多看一些可以直接说。" if zh
                           else "Since you're traveling with older parents or young kids, I'll start with a relaxed pace (fewer stops a day, more rest). Tell me if you'd like to see more.")
        if question is None and not self.pace.value and not self.asked_pace:
            self.asked_pace = True
            question = {"kind": "choose", "target": "pace",
                        "text": "这次想怎么玩？选一个就行，也可以直接说。" if zh else "What pace do you prefer? Pick one or just tell me.",
                        "options": copy.deepcopy(PACE_OPTIONS)}
        if question is not None:
            self.pending = question if question.get("kind") in ("choose", "confirm_date", "ask_year", "confirm_park") else None
            self.asked = question.get("kind")
            return Turn("needs_input", self._public(question, zh), None, notices, trace)
        self.pending = None
        self.asked = None
        return Turn("ready", None, self.request(), notices, trace)

    def _needs_easy_pace(self) -> bool:
        """同行里有老人、坐轮椅的，或者最小的孩子不到 7 岁"""
        party = self.party
        return bool(party.get("seniors") or party.get("wheelchair") or party.get("youngestKid", 99) < 7)

    def _special_pending(self, zh: bool) -> dict | None:
        pending = self.pending
        if not pending:
            return None
        if pending["kind"] == "confirm_park":
            table = catalog.parks()
            park = table[pending["code"]]
            known = [table[c].name_zh if zh else table[c].name_en for c in self.parks.value or [] if c != pending["code"]]
            if zh:
                text = f"你说的“{pending['said']}”是{park.name_zh}（{park.name_en}）吗？" + (f"{'、'.join(known)}已经记下了。" if known else "")
            else:
                text = f"By “{pending['said']}”, did you mean {park.name_en}?" + (f" I've noted {', '.join(known)}." if known else "")
            return {**pending, "text": text}
        if pending["kind"] == "choose" and pending.get("target") == "parks" and "text" in pending and not self.parks.value:
            return pending  # “西雅图附近的国家公园”：列出这几座问去哪几座
        if pending["kind"] == "ask_year":
            month, day = pending["month"], pending["day"]
            error = pending.get("error")
            text = (f"{error}。" if error else "") + (f"{month} 月 {day} 日是哪一年？" if zh else f"Which year for {calendar_name(month)} {day}?")
            return {"kind": "ask_year", "text": text, "month": month, "day": day}
        if pending["kind"] == "choose" and pending.get("target") == "days" and "text" not in pending:
            dates_days, said_days = (option["value"] for option in pending["options"])
            pending["text"] = (f"按你说的日期算是 {dates_days} 天，你又说玩 {said_days} 天，按哪个排？" if zh else
                               f"Those dates make {dates_days} days, but you also said {said_days}. Which should I use?")
            return pending
        if pending["kind"] == "bad_date":
            self.pending = None
            return {"kind": "dates", "text": pending["text"] + "，请再说一下出发日期。" if zh else
                    pending.get("en", "That date doesn't exist.") + " What's your start date?"}
        return None

    def _date_question(self, zh: bool) -> dict:
        parts = self.date
        if parts and parts.month is not None and parts.day is not None and parts.resolved_year(self.reference) is None:
            candidate = next_occurrence(parts.month, parts.day, self.reference)
            if candidate and candidate.isoformat() not in self.rejected_dates:
                this_year = candidate.year == self.reference.year
                if zh:
                    reason = "" if this_year else f"今年的 {parts.month} 月 {parts.day} 日已经过了，"
                    text = f"{reason}是 {candidate.year} 年 {parts.month} 月 {parts.day} 日出发吗？"
                else:
                    reason = "" if this_year else f"{calendar_name(parts.month)} {parts.day} has already passed this year. "
                    text = f"{reason}Do you mean {calendar_name(parts.month)} {parts.day}, {candidate.year}?"
                return {"kind": "confirm_date", "text": text, "date": candidate.isoformat(), "month": parts.month, "day": parts.day}
            return {"kind": "ask_year", "text": f"{parts.month} 月 {parts.day} 日是哪一年？" if zh else f"Which year for {calendar_name(parts.month)} {parts.day}?",
                    "month": parts.month, "day": parts.day}
        if parts and parts.month is not None:
            return {"kind": "dates", "text": "那个月具体哪天出发？只知道月份也可以，我按月中排。" if zh else "Which day that month? If you only know the month, I'll plan around mid-month."}
        return {"kind": "dates", "text": "打算什么时候去？说个日期或者月份就行。" if zh else "When are you going? A date or just a month is fine."}

    def _origin_question(self, zh: bool) -> dict:
        table = catalog.parks()
        main = table[self.parks.value[0]]
        options = [self._airport_option(code) for code in main.airports[:4] if code in catalog.airports()]
        said = self.origin.evidence if self.origin.source == "unknown" else None
        if zh:
            text = (f"“{said}”不在我常用的机场里。" if said else "") + f"从哪个机场进出？去{main.name_zh}常用的是下面几个，也可以说别的城市。"
        else:
            text = (f"“{said}” isn't one of the airports I know. " if said else "") + f"Which airport are you flying into? These are common for {main.name_en}."
        return {"kind": "choose", "target": "origin", "text": text, "options": options}

    @staticmethod
    def _airport_option(code: str) -> dict:
        airport = catalog.airports()[code]
        english = catalog.english_city(code)
        # 同名城市要能说“俄勒冈那个”“缅因那个”“杜勒斯”：选项里写上地区
        region = REGION_ZH.get(code)
        city = f"{airport.city}（{region}）" if region and region not in airport.city else airport.city
        return {"value": code, "zh": f"{city} · {airport.name_zh}（{code}）", "en": f"{english} ({code})" if english else code}

    @staticmethod
    def _public(question: dict, zh: bool) -> dict:
        """给用户看的问题：只留文字和选项，不带内部字段"""
        public = {"kind": question["kind"], "text": question["text"]}
        if question.get("options"):
            public["options"] = [
                {"label": option["zh"] if zh else option["en"], **({"note": option["zhNote"] if zh else option["enNote"]} if "zhNote" in option else {})}
                for option in question["options"]
            ]
        return public

    @staticmethod
    def _source(item: Field) -> dict:
        source = {"source": item.source or "default"}
        if item.evidence:
            source["evidence"] = item.evidence[:200]
        return source


def calendar_name(month: int) -> str:
    import calendar as _calendar
    return _calendar.month_name[month]
