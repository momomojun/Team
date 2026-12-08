"""从用户原话片段里读日期、天数。只认写得清楚的说法；读不出来的交给对话去问，不猜。

所有和“今天”有关的判断都用调用方给的 reference（评测时固定），不读运行机器的时钟。
"""
from __future__ import annotations

import calendar
import datetime as dt
import re
from dataclasses import dataclass

from .text import normalize

MONTHS_EN = {name.lower(): i for i, name in enumerate(calendar.month_name) if name}
MONTHS_EN.update({name.lower(): i for i, name in enumerate(calendar.month_abbr) if name})
MONTH_EN = "|".join(sorted(MONTHS_EN, key=len, reverse=True))
ZH_DIGITS = {"零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
EN_NUMBERS = dict(zip("one two three four five six seven eight nine ten eleven twelve thirteen fourteen".split(), range(1, 15)))
ZH_NUMBER = r"[零一二两三四五六七八九十]+"


def zh_number(token: str) -> int | None:
    if token.isdecimal():
        return int(token)
    if token.lower() in EN_NUMBERS:
        return EN_NUMBERS[token.lower()]
    if "十" in token:
        left, _, right = token.partition("十")
        return (ZH_DIGITS.get(left, 1) if left else 1) * 10 + (ZH_DIGITS.get(right, 0) if right else 0)
    if len(token) == 1 and token in ZH_DIGITS:
        return ZH_DIGITS[token]
    return None


@dataclass
class DateParts:
    """一个日期片段读出来的东西；没写的部分是 None"""
    year: int | None = None
    month: int | None = None
    day: int | None = None
    relative_year: int | None = None  # 今年 0、明年 1、后年 2

    def resolved_year(self, reference: dt.date) -> int | None:
        if self.year is not None:
            return self.year
        if self.relative_year is not None:
            return reference.year + self.relative_year
        return None


NUM = r"(\d{1,2}|" + ZH_NUMBER + r")"
PATTERNS = [
    # 2027-06-01、2027/6/1
    (re.compile(r"(?P<y>\d{4})[-/.](?P<m>\d{1,2})[-/.](?P<d>\d{1,2})"), "ymd"),
    # 2027年6月1日、2027年6月
    (re.compile(r"(?P<y>\d{4})\s*年\s*" + NUM.replace("(", "(?P<m>", 1) + r"\s*月(?:\s*" + NUM.replace("(", "(?P<d>", 1) + r"\s*[日号])?"), "zh"),
    # 明年6月1日、今年十二月、6月1号、五月
    (re.compile(r"(?P<rel>今年|明年|后年)?\s*" + NUM.replace("(", "(?P<m>", 1) + r"\s*月(?:份)?(?:\s*" + NUM.replace("(", "(?P<d>", 1) + r"\s*[日号])?"), "zh"),
    # 2027 June 8 / 2027 Jun 8：年份写在前面（新加坡、香港用户夹英文时常这么写）
    (re.compile(r"\b(?P<y>\d{4})\s+(?P<mn>" + MONTH_EN + r")\b\.?(?:\s+(?P<d>\d{1,2})(?!\d)(?:st|nd|rd|th)?)?", re.I), "en"),
    # 1 June 2027 / 8th June：要在“June 1, 2027”前面，不然“8 June 2027”会被读成“June 2027”、丢了日子
    (re.compile(r"\b(?P<d>\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?P<mn>" + MONTH_EN + r")\b(?:,?\s+(?P<y>\d{4}))?", re.I), "en"),
    # June 1, 2027 / June 1 / June 2027 / next June
    (re.compile(r"(?P<rel>next|this)?\s*\b(?P<mn>" + MONTH_EN + r")\b\.?\s*(?:(?P<d>\d{1,2})(?!\d)(?:st|nd|rd|th)?)?(?:,?\s*(?P<y>\d{4}))?", re.I), "en"),
    # 只有年份：2027年、明年（和前面的月日合起来用）
    (re.compile(r"(?P<y>\d{4})\s*年(?!\s*\d)|(?P<rel>今年|明年|后年)(?!\s*[\d零一二两三四五六七八九十]+\s*月)"), "year"),
]
RELATIVE = {"今年": 0, "明年": 1, "后年": 2, "this": 0, "next": None}


CN_YEAR = re.compile(r"([〇零一二三四五六七八九]{4})\s*年")
CN_DIGIT = {"〇": "0", "零": "0", "一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6", "七": "7", "八": "8", "九": "9"}


def parse_date_spans(spans: list[str]) -> tuple[list[DateParts], list[str]]:
    """读出每个日期片段；返回 (读到的日期, 读不懂的片段)"""
    found: list[DateParts] = []
    unread: list[str] = []
    for span in spans:
        # “二〇二七年” → “2027年”
        text = CN_YEAR.sub(lambda m: "".join(CN_DIGIT[ch] for ch in m.group(1)) + "年", normalize(span))
        hits: list[tuple[int, int, DateParts]] = []
        for pattern, _kind in PATTERNS:
            for match in pattern.finditer(text):
                if any(match.start() < end and match.end() > start for start, end, _ in hits):
                    continue
                groups = match.groupdict()
                parts = DateParts()
                if groups.get("y"):
                    parts.year = int(groups["y"])
                if groups.get("m"):
                    parts.month = zh_number(groups["m"])
                if groups.get("mn"):
                    parts.month = MONTHS_EN[groups["mn"].lower()]
                if groups.get("d"):
                    parts.day = zh_number(groups["d"])
                rel = groups.get("rel")
                if rel:
                    parts.relative_year = RELATIVE.get(rel.lower(), RELATIVE.get(rel))
                    if rel.lower() == "next" and parts.month is not None:
                        parts.relative_year = None  # “next June” 交给“下一个 6 月”去算
                if parts.month is None and parts.year is None and parts.relative_year is None:
                    continue
                if parts.month is not None and not 1 <= parts.month <= 12:
                    continue
                hits.append((match.start(), match.end(), parts))
        if hits:
            found.extend(parts for _, _, parts in sorted(hits, key=lambda hit: hit[0]))
        else:
            unread.append(span)
    return found, unread


# ---------- 口语里的日期（11-27 口语英文实测）：节日、上中下旬 ----------
def _nth_weekday(year: int, month: int, weekday: int, n: int) -> dt.date:
    """某月第 n 个星期几（n = -1 是最后一个）"""
    if n > 0:
        first = dt.date(year, month, 1)
        return first + dt.timedelta(days=(weekday - first.weekday()) % 7 + 7 * (n - 1))
    last = dt.date(year, month, calendar.monthrange(year, month)[1])
    return last - dt.timedelta(days=(last.weekday() - weekday) % 7)


# 出发日按“过节那几天出去玩”算：感恩节当天（周四）、Memorial Day / Labor Day 的长周末从周六开始、圣诞前一天、跨年前一天
HOLIDAYS = [
    (re.compile(r"thanks ?giving|感恩节", re.I), lambda y: _nth_weekday(y, 11, 3, 4)),
    (re.compile(r"memorial day|阵亡将士纪念日", re.I), lambda y: _nth_weekday(y, 5, 0, -1) - dt.timedelta(days=2)),
    (re.compile(r"labou?r day(?! *in)|美国劳工节", re.I), lambda y: _nth_weekday(y, 9, 0, 1) - dt.timedelta(days=2)),
    (re.compile(r"christmas eve|平安夜", re.I), lambda y: dt.date(y, 12, 24)),
    (re.compile(r"christmas|xmas|圣诞", re.I), lambda y: dt.date(y, 12, 24)),
    (re.compile(r"new year'?s eve|跨年", re.I), lambda y: dt.date(y, 12, 31)),
    (re.compile(r"new year'?s day|元旦", re.I), lambda y: dt.date(y, 1, 1)),
    (re.compile(r"new year'?s?(?! *day)", re.I), lambda y: dt.date(y, 12, 30)),
    (re.compile(r"independence day|fourth of july|july fourth", re.I), lambda y: dt.date(y, 7, 4)),
    (re.compile(r"国庆(?:节|假期|长假)?", re.I), lambda y: dt.date(y, 10, 1)),
]
def expand_date_words(text: str, reference: dt.date) -> str:
    """写了年份的节日换成具体日子：“over thanksgiving 2026”→“November 26, 2026”。
    没写年份的照旧不认、去追问（holdout-v1 的 H07 圣诞、H08 国庆按设计要先问）；“6月底”“late june”照旧只算月份（H09）"""
    for pattern, when in HOLIDAYS:
        match = pattern.search(text)
        year_match = re.search(r"(?<!\d)(20\d{2})(?!\d)\s*年?", text) if match else None
        if not match or not year_match:
            continue
        day = when(int(year_match.group(1)))
        text = text[:year_match.start()] + " " + text[year_match.end():]
        match = pattern.search(text)
        return text[:match.start()] + f"{calendar.month_name[day.month]} {day.day}, {day.year}" + text[match.end():]
    return text


def merge(previous: DateParts | None, new: DateParts) -> DateParts:
    """后来补充的日期和前面说的合起来：先说“2027年12月”再说“12月19日”，年份留着（V3 实验里会丢）"""
    if previous is None:
        return new
    if new.month is None:  # 只补了年份
        return DateParts(new.year if new.year is not None else previous.year, previous.month, previous.day,
                         new.relative_year if new.year is None else None)
    if new.year is None and new.relative_year is None and previous.month == new.month:
        return DateParts(previous.year, new.month, new.day if new.day is not None else previous.day, previous.relative_year)
    return new


def next_occurrence(month: int, day: int, reference: dt.date) -> dt.date | None:
    """今天以后最近的这个月日（2 月 29 日找最近的闰年）"""
    for year in range(reference.year, reference.year + 9):
        try:
            date = dt.date(year, month, day)
        except ValueError:
            continue
        if date >= reference:
            return date
    return None


# “4ish days”“4-ish days”（11-27 口语英文）：ish 是“左右”，按 4 天
DAYS_RE = re.compile(r"(?<!第)(\d+|" + ZH_NUMBER + r"|" + "|".join(EN_NUMBERS) + r")(?:\s*-?\s*ish)?\s*(?:个)?\s*(天|days?\b|晚|夜|nights?\b)", re.I)
# 台湾、香港常说“玩五日”“三日游”：“日”也是天数，但不能把日期（6月5日、1日到5日）当成天数
DAYS_RI = re.compile(r"(?<![第月号\d零一二两三四五六七八九十到至~\-–—])(\d+|" + ZH_NUMBER + r")\s*(?:个)?\s*日(?![本程期子])")
WEEK_RE = re.compile(r"(?<!第)(\d+|[一二两三]|a|one|two|three)\s*(?:个)?\s*(周|星期|礼拜|weeks?\b)", re.I)


def parse_days(span: str | None) -> int | None:
    """“5天”“两天”“一周”“两个星期”“four days” → 天数；“3晚”按 4 天算；“第二天”不是天数；
    读不出来、说了好几个数的是 None"""
    if not span:
        return None
    text = normalize(span)
    # “3-7天”“三到五天”“3 to 5 days”：没说定，不替用户挑
    if re.search(r"(\d+|" + ZH_NUMBER + r")\s*(?:-|–|—|~|～|到|至|\bto\b|\bor\b|或)\s*(\d+|" + ZH_NUMBER + r")\s*(?:个)?\s*(?:天|日|晚|夜|days?\b|nights?\b)", text, re.I):
        return None
    # “a long weekend”：周五到周日，3 天
    if re.search(r"\blong weekend\b|长周末", text, re.I) and not DAYS_RE.search(text) and not DAYS_RI.search(text):
        return 3
    weeks = WEEK_RE.findall(text)
    if weeks and not DAYS_RE.search(text) and not DAYS_RI.search(text):
        token = weeks[0][0].lower()
        count = 1 if token in ("a", "one") else zh_number(token)
        return count * 7 if count and len(weeks) == 1 else None
    matches = DAYS_RE.findall(text) + [(number, "天") for number in DAYS_RI.findall(text)]
    if not matches:
        return None
    # “5天4晚”：按天算
    day_values = [zh_number(n) for n, unit in matches if unit.lower().startswith(("天", "day"))]
    night_values = [zh_number(n) for n, unit in matches if not unit.lower().startswith(("天", "day"))]
    if day_values:
        return day_values[0] if len(set(day_values)) == 1 and day_values[0] is not None else None
    if len(set(night_values)) == 1 and night_values[0] is not None:
        return night_values[0] + 1
    return None


WEEKDAY_ZH = {"一": 0, "二": 1, "三": 2, "四": 3, "五": 4, "六": 5, "日": 6, "天": 6, "末": 5}
WEEKDAY_EN = {name.lower(): i for i, name in enumerate(calendar.day_name)}
WEEKDAY_EN.update({name.lower(): i for i, name in enumerate(calendar.day_abbr)})
_EN_DAYS = "|".join(sorted(WEEKDAY_EN, key=len, reverse=True))
_EN_FULL_DAYS = "|".join(name.lower() for name in calendar.day_name)
_EN_ABBR_DAYS = "|".join(name.lower() for name in calendar.day_abbr)
RELATIVE_DAY = [  # 先长后短：“大后天”在“后天”前面
    (re.compile(r"大后天"), 3), (re.compile(r"后天|day after tomorrow", re.I), 2),
    # tomorrow 常打错（11-23 仓库主人打成 tomoroow，又问了一遍日期）：tomorow、tommorow、tomoroow、tmr、tmrw 都认
    (re.compile(r"明天|明日|\bt[o0]?m{1,2}[o0]?r{1,2}[o0]{1,2}w\b|\btmrw?\b", re.I), 1), (re.compile(r"今天|今日|today", re.I), 0),
]
WEEK_ZH = re.compile(r"(下下|下个?|这个?|本)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天末])|(下下|下个?|这个?|本)?\s*(周末)")
# 缩写（Sun、Sat、Wed……）要前面有 next / this / on 才算：“Going-to-the-Sun Road”的 Sun 不是星期天（12-03 网页里试例句，排成了 12 月 6 日）；
# 用连字符连着的也不算
WEEK_EN = re.compile(
    r"(?<![-\w])(?:(next|this|on)\s+)?(" + _EN_FULL_DAYS + r"|weekend)\b(?!-)|(?<![-\w])(next|this|on)\s+(" + _EN_ABBR_DAYS + r")\b(?!-)",
    re.I,
)
# 只说“下周”“下个星期”“next week”、没说星期几：按那个星期的周一出发（10-21 仓库主人试用时说“下周”，被当成没说日期又问了一遍）
NEXT_WEEK = re.compile(r"(下下|下个?)\s*(?:周|星期|礼拜)(?!\s*[一二三四五六日天末])|\b(week after next|next week)\b", re.I)
MONTH_DAY_REL = re.compile(r"(下下个?|下个?|这个?|本)\s*月\s*(\d{1,2}|" + ZH_NUMBER + r")\s*[号日]")
DAY_ONLY = re.compile(r"(?<![月\d])(\d{1,2}|" + ZH_NUMBER + r")\s*(?:号|日(?=\s*(?:出发|走|开始|到|飞|动身|启程|去)))")


def relative_date(text: str, reference: dt.date) -> tuple[dt.date, str] | None:
    """“今天”“明天”“后天”“这周六”“下周末”“19号”“下个月5号”“tomorrow”“next Saturday” → 具体哪一天（按 reference 算）和原话。
    写了月份的（“10月19号”）不归这里管，交给 parse_date_spans；“玩五日”不是日期"""
    text = normalize(text)
    for pattern, offset in RELATIVE_DAY:
        match = pattern.search(text)
        if match:
            return reference + dt.timedelta(days=offset), match.group(0)
    match = WEEK_ZH.search(text)
    if match:
        prefix = match.group(1) or match.group(3) or ""
        weekday = WEEKDAY_ZH[match.group(2)] if match.group(2) else 5  # 周末按周六算
        return _weekday(reference, weekday, prefix), match.group(0).strip()
    match = WEEK_EN.search(text)
    if match and not re.search(MONTH_EN, text, re.I):
        word = (match.group(2) or match.group(4)).lower()
        weekday = 5 if word == "weekend" else WEEKDAY_EN[word]
        prefix = {"next": "下", "this": "这"}.get((match.group(1) or match.group(3) or "").lower(), "")
        return _weekday(reference, weekday, prefix), match.group(0).strip()
    match = NEXT_WEEK.search(text)
    if match:
        later = (match.group(1) or "").startswith("下下") or (match.group(2) or "").lower().startswith("week after")
        return _weekday(reference, 0, "下下" if later else "下"), match.group(0).strip()
    match = MONTH_DAY_REL.search(text)
    if match:
        offset = 2 if match.group(1).startswith("下下") else 1 if match.group(1).startswith("下") else 0
        return _month_day(reference, offset, zh_number(match.group(2)), match.group(0).strip())
    match = DAY_ONLY.search(text)
    if match:
        day = zh_number(match.group(1))
        # 只说“5号”：这个月的 5 号已经过了就是下个月
        return _month_day(reference, 1 if day is not None and day < reference.day else 0, day, match.group(0).strip())
    return None


def _month_day(reference: dt.date, offset: int, day: int | None, said: str) -> tuple[dt.date, str] | None:
    if day is None or not 1 <= day <= 31:
        return None
    year, month = reference.year, reference.month + offset
    while month > 12:
        year, month = year + 1, month - 12
    try:
        return dt.date(year, month, day), said
    except ValueError:
        return None


def _weekday(reference: dt.date, weekday: int, prefix: str) -> dt.date:
    """“这周六”是这个星期（周一到周日）的周六，已经过了就算下一个；“下周六”是下个星期的；只说“周六”是今天以后最近的周六"""
    monday = reference - dt.timedelta(days=reference.weekday())
    if prefix.startswith("下下"):
        return monday + dt.timedelta(days=14 + weekday)
    if prefix.startswith("下"):
        return monday + dt.timedelta(days=7 + weekday)
    date = monday + dt.timedelta(days=weekday)
    if prefix:  # 这周、本周
        return date if date >= reference else date + dt.timedelta(days=7)
    return date if date > reference else date + dt.timedelta(days=7)


def relative_month(span: str, reference: dt.date) -> int | None:
    """“下个月”“下下个月”“这个月”“next month”“this month” → 几月（按 reference 算）"""
    text = normalize(span).lower()
    offset = None
    if re.search(r"下下个?月|month after next", text):
        offset = 2
    elif re.search(r"下个?月|next month", text):
        offset = 1
    elif re.search(r"这个月|本月|this month", text):
        offset = 0
    if offset is None:
        return None
    return (reference.month - 1 + offset) % 12 + 1


def date_range_days(text: str, first: DateParts, second: DateParts, reference: dt.date) -> int | None:
    """“6月1日到6月5日”：两个日期之间用“到”“至”“-”“to”连起来才算范围，返回一共几天"""
    if not re.search(r"至|到|[—–~～-]|\bto\b|\bthrough\b|\buntil\b", text, re.I):
        return None
    if first.month is None or first.day is None or second.month is None or second.day is None:
        return None
    year = first.resolved_year(reference) or (next_occurrence(first.month, first.day, reference) or reference).year
    try:
        start = dt.date(year, first.month, first.day)
        end = dt.date(second.resolved_year(reference) or year, second.month, second.day)
    except ValueError:
        return None
    if end < start:
        end = end.replace(year=end.year + 1)
    return (end - start).days + 1


# “周日晚上要飞回去”“周日离开”：后一个星期几是这趟结束的那天
TRIP_END = re.compile(r"回去|回来|飞回|回国|回家|离开|飞走|返程|结束|走了?\b|为止|\bback\b|\bleave\b|\bfly (?:home|out)\b|\bhead home\b", re.I)
RANGE_LINK = re.compile(r"\s*(?:到|至|-|–|—|~|～|\bto\b|\bthrough\b|\buntil\b)\s*$", re.I)


def weekday_range(text: str, reference: dt.date) -> tuple[dt.date, int] | None:
    """“下周四到拉斯维加斯，周日晚上要飞回去”“这周五到周日”：说了两个星期几、后一个是这趟结束的那天 → (出发那天, 一共几天)。
    后一个没写“下周”的，是出发以后最近的那个星期几（12-06 难的长对话 H07：以前只认出下周四，一直追问玩几天）"""
    text = normalize(text)
    hits = list(WEEK_ZH.finditer(text))
    if len(hits) < 2:
        return None
    first, second = hits[0], hits[1]
    between, after = text[first.end():second.start()], text[second.end():second.end() + 16]
    if not (RANGE_LINK.fullmatch(between) or TRIP_END.search(after)):
        return None

    def weekday_of(match: re.Match) -> tuple[int, str]:
        prefix = match.group(1) or match.group(3) or ""
        return (WEEKDAY_ZH[match.group(2)] if match.group(2) else 5), prefix

    weekday, prefix = weekday_of(first)
    start = _weekday(reference, weekday, prefix)
    end_weekday, end_prefix = weekday_of(second)
    end = _weekday(reference, end_weekday, end_prefix) if end_prefix else start + dt.timedelta(days=(end_weekday - start.weekday()) % 7)
    days = (end - start).days + 1
    return (start, days) if 1 <= days <= 14 else None
