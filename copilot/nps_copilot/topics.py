"""普通人常问、按关键词找资料找不准的几件事（12-07 hard-v2）：危不危险、轮椅婴儿车老人小孩能不能去、能不能带狗、
手机信号、厕所。问到这些时，按问题认出是哪件事，直接把网站整理好的资料（contracts/topics.json，
npm run copilot:contracts 生成：安全模块、同行适合度、景点说明里写的没信号的地方）写成几行，
和查询工具查到的结果一起交给回答问题的模型；没问这些的问题什么都不加，提示词不变。

网站没有的（各公园带狗的具体规定、厕所在哪）老实说没有，指到官网；不编。
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from .text import normalize

PATH = Path(__file__).resolve().parents[1] / "contracts" / "topics.json"

# 危险：每种危险的说法 → 安全模块（src/data/safety.ts）里的 id
HAZARD_WORDS: list[tuple[str, re.Pattern[str]]] = [(hazard, re.compile(pattern, re.I)) for hazard, pattern in [
    ("bear", r"熊(?!猫)|灰熊|黑熊|\bbears?\b(?!\s*lake)|grizzl|bear spray"),
    ("bison", r"野牛|\bbison\b|\bbuffalo\b"),
    ("moose-elk", r"驼鹿|马鹿|麋鹿|\bmoose\b|\belk\b"),
    ("mountain-lion", r"美洲狮|山狮|\bcougars?\b|mountain lions?|\bpumas?\b"),
    ("snake", r"蛇|\bsnakes?\b|rattlesnake"),
    ("alligator", r"鳄鱼|\balligators?\b|\bcrocodiles?\b|\bgators?\b"),
    ("fall", r"悬崖|崖边|栏杆|护栏|掉下去|摔下去|坠崖|\bcliffs?\b|railings?|guard ?rails?|drop-?offs?|fall (?:off|down)"),
    ("water", r"溺水|淹死|急流|\bdrown|rip current|strong current"),
    ("flash-flood", r"山洪|洪水|\bflash floods?\b|\bfloods?\b"),
    ("heat", r"太热|高温|中暑|热不热|热死|\bheat\b|too hot|\bheatstroke"),
    ("thermal", r"热泉|地热|冒热气|间歇泉|热水池|hot springs?|thermal|geysers?|boiling"),
    ("lightning", r"(?<!尼)雷(?!尼)|闪电|lightning|thunderstorms?"),
    ("altitude", r"高反|高原反应|海拔高|\baltitude\b|elevation sickness"),
    ("cold", r"失温|冻死|冻伤|\bhypothermia\b|frostbite|freezing"),
    ("driving", r"山路|不敢开|开车.{0,6}(?:怕|危险|陡|弯)|(?:陡|弯).{0,4}路|scary.{0,20}(?:road|drive)|nervous.{0,10}driv|mountain road|winding road|cliffside road"),
]]
DANGER = re.compile(r"危险|安全吗|安不安全|安全|担心|害怕|有点怕|\bdangerous\b|\bsafe\b|\bunsafe\b|\bscary\b|\bworried\b|\brisky?\b", re.I)

WHEELCHAIR = re.compile(r"轮椅|无障碍|wheelchair|accessible|accessibility", re.I)
STROLLER = re.compile(r"婴儿车|推车|bb车|stroller|pram|\bbuggy\b", re.I)
KIDS = re.compile(r"孩子|小孩|宝宝|儿童|小朋友|婴儿|\d+\s*岁的|\bkids?\b|\bchild(?:ren)?\b|toddler|\bbaby\b|year[- ]old|\byo\b", re.I)
SENIORS = re.compile(r"老人|爸妈|父母|老年|长辈|腿脚|膝盖|走不动|不用走|少走|不想走|走路少|\bseniors?\b|elderly|\bparents\b|\bknees?\b|"
                     r"without walking|walk(?:ing)? much|mobility|\bin (?:their|his|her) [6-9]0s\b", re.I)
DOG = re.compile(r"狗|宠物|毛孩子|\bdogs?\b|\bpets?\b|\bpupp(?:y|ies)\b", re.I)
SIGNAL = re.compile(r"信号|没网|网络|上网|迷路|离线|\bsignal\b|reception|\bcell(?:ular)?\b|\bwi-?fi\b|offline|get lost", re.I)
RESTROOM = re.compile(r"厕所|洗手间|卫生间|上厕所|\brestrooms?\b|\bbathrooms?\b|\btoilets?\b", re.I)
# “行不行”“能去吗”：行程里带着孩子、老人时，问点了名的景点就给同行适合度
OK_Q = re.compile(r"行不行|行吗|能去吗|能不能去|可以吗|可以去吗|能走吗|合适吗|\bok\b|okay|alright|can (?:we|i|she|he|they)|suitable|\bsafe\b", re.I)
SUFFIX = re.compile(r"\s*(?:步道|观景点|观景台|trail|overlook|viewpoint|point)$", re.I)

FIT_ZH = {
    "wheelchair": {"yes": "坐轮椅能去", "assisted": "坐轮椅要有人协助", "partial": "坐轮椅只能到一部分", "no": "坐轮椅去不了"},
    "stroller": {"yes": "婴儿车全程能推", "partial": "婴儿车只能推一部分", "no": "婴儿车推不了（要用背带）"},
    "seniors": {"ok": "老人没问题", "caution": "老人量力而行", "no": "不建议老人去"},
}
FIT_EN = {
    "wheelchair": {"yes": "wheelchair accessible", "assisted": "wheelchair with assistance", "partial": "wheelchair: part of it only", "no": "not wheelchair accessible"},
    "stroller": {"yes": "stroller friendly", "partial": "stroller: part of the way", "no": "no strollers (use a carrier)"},
    "seniors": {"ok": "fine for seniors", "caution": "seniors: take it easy", "no": "not recommended for seniors"},
}
HAZARD_ZH = {"dropoff": "悬崖、没有护栏", "scramble": "要手脚并用、铁链梯子", "thermal": "地热", "flashFlood": "山洪", "water": "急流冷水",
             "heat": "高温", "altitude": "高海拔", "wildlife": "野生动物", "remote": "偏远", "motion": "晕机晕船"}
HAZARD_EN = {"dropoff": "unfenced drop-offs", "scramble": "scrambling or chains", "thermal": "thermal areas", "flashFlood": "flash floods",
             "water": "swift cold water", "heat": "heat", "altitude": "high altitude", "wildlife": "wildlife", "remote": "remote",
             "motion": "motion sickness"}
# 景点同行适合度里的危险 → 安全模块的危险（“带孩子去会不会危险”按这座公园景点上标的危险挑）
HAZARD_MAP = {"dropoff": "fall", "scramble": "fall", "thermal": "thermal", "flashFlood": "flash-flood", "water": "water", "heat": "heat",
              "altitude": "altitude"}


@lru_cache(maxsize=1)
def data() -> dict:
    return json.loads(PATH.read_text(encoding="utf-8"))


def asked(question: str) -> set[str]:
    """问题问到了哪几件事：safety / access / dog / signal / restroom"""
    text = normalize(question)
    out = set()
    if DANGER.search(text) or any(pattern.search(text) for _, pattern in HAZARD_WORDS):
        out.add("safety")
    if WHEELCHAIR.search(text) or STROLLER.search(text) or SENIORS.search(text) or (KIDS.search(text) and re.search(
            r"能去|能不能|可以去|行不行|适合|能走|走得了|ok\b|okay|can (?:we|i|she|he|they)|suitable|safe", text, re.I)):
        out.add("access")
    if DOG.search(text):
        out.add("dog")
    if SIGNAL.search(text):
        out.add("signal")
    if RESTROOM.search(text):
        out.add("restroom")
    return out


def _park_name(code: str, zh: bool) -> str:
    names = data()["names"].get(code) or {}
    return names.get("zh" if zh else "en") or code


def _fit_line(attraction_id: str, zh: bool) -> str | None:
    fit = data()["fit"].get(attraction_id)
    if not fit:
        return None
    labels = FIT_ZH if zh else FIT_EN
    kids = fit["kidsFromAge"]
    bits = [labels["wheelchair"][fit["wheelchair"]], labels["stroller"][fit["stroller"]], labels["seniors"][fit["seniors"]]]
    if zh:
        bits.insert(0, "背着抱着的婴儿也能去" if kids == 0 else f"建议 {kids} 岁以上的孩子")
        if fit.get("minAge"):
            bits.append(f"官方要求至少 {fit['minAge']} 岁")
        if fit.get("hazards"):
            bits.append("要注意：" + "、".join(HAZARD_ZH[h] for h in fit["hazards"]))
        line = f"- {fit['nameZh']}（同行适合度）：" + "；".join(bits)
        if fit.get("noteZh"):
            line += f"。说明：{fit['noteZh']}"
    else:
        bits.insert(0, "fine even for babies in a carrier" if kids == 0 else f"recommended for kids {kids}+")
        if fit.get("minAge"):
            bits.append(f"official minimum age {fit['minAge']}")
        if fit.get("hazards"):
            bits.append("watch for: " + ", ".join(HAZARD_EN[h] for h in fit["hazards"]))
        line = f"- {fit['nameEn']} (who can go): " + "; ".join(bits)
        if fit.get("noteZh"):
            line += f". Note (in Chinese on the site): {fit['noteZh']}"
    if fit.get("source"):
        line += f"（来源：{fit['source']}）" if zh else f" (source: {fit['source']})"
    return line


def _ranked(rows: list[dict]) -> list[dict]:
    return sorted(rows, key=lambda row: (not row.get("mustSee"), row.get("rank") or 999))


def _who(text: str, party: dict) -> dict:
    who = dict(party or {})
    if WHEELCHAIR.search(text):
        who["wheelchair"] = True
    if STROLLER.search(text):
        who["stroller"] = True
    if SENIORS.search(text):
        who["seniors"] = True
    if (match := re.search(r"(\d{1,2})\s*(?:岁|-?\s*years?[- ]old|yo\b)", text, re.I)) and int(match.group(1)) <= 17:
        who["youngestKid"] = int(match.group(1))
    elif KIDS.search(text) and "youngestKid" not in who:
        who["youngestKid"] = 3 if re.search(r"宝宝|婴儿|toddler|baby", text, re.I) else 6
    return who


def _easy_for(row: dict, who: dict) -> bool:
    if who.get("wheelchair") and row["wheelchair"] != "yes":
        return False
    if who.get("stroller") and row["stroller"] != "yes":
        return False
    if who.get("seniors") and row["seniors"] != "ok":
        return False
    if "youngestKid" in who and (row["kidsFromAge"] > who["youngestKid"] or row.get("minAge", 0) > who["youngestKid"]):
        return False
    return True


def _who_text(who: dict, zh: bool) -> str:
    bits = []
    if who.get("wheelchair"):
        bits.append("坐轮椅" if zh else "a wheelchair")
    if who.get("stroller"):
        bits.append("推婴儿车" if zh else "a stroller")
    if who.get("seniors"):
        bits.append("老人" if zh else "seniors")
    if "youngestKid" in who:
        bits.append(f"{who['youngestKid']} 岁的孩子" if zh else f"a {who['youngestKid']}-year-old")
    return ("、".join(bits) if zh else ", ".join(bits)) or ("同行的人" if zh else "your group")


def access_lines(text: str, parks: list[str], named: list[str], party: dict, zh: bool, lists: bool = True) -> list[str]:
    """lists=False：只给点了名的景点（search agent 自己会按同行的人筛景点，整份清单反而让它少查了别的条件）"""
    lines = [line for line in (_fit_line(a, zh) for a in named[:3]) if line]
    if named or not lists:
        return lines
    who = _who(text, party)
    rows = list(data()["fit"].values())
    if not parks:
        # 还没定公园（“坐轮椅去哪个公园最方便”）：按网站的标注数一数，这类景点最多的几座
        counts: dict[str, int] = {}
        for row in rows:
            if _easy_for(row, who):
                counts[row["park"]] = counts.get(row["park"], 0) + 1
        top = sorted(counts.items(), key=lambda item: -item[1])[:6]
        if top:
            listed = ("、" if zh else ", ").join(f"{_park_name(code, zh)}（{n} 个）" if zh else f"{_park_name(code, zh)} ({n})" for code, n in top)
            lines.append(f"- 网站给每个景点标了{_who_text(who, zh)}能不能去；这类景点最多的公园：{listed}" if zh else
                         f"- The site marks every sight for {_who_text(who, zh)}; parks with the most such sights: {listed}")
        return lines
    for code in parks[:2]:
        ok = [row for row in _ranked([row for row in rows if row["park"] == code]) if _easy_for(row, who)]
        total = sum(1 for row in rows if row["park"] == code)
        names = ("、" if zh else ", ").join(row["nameZh" if zh else "nameEn"] for row in ok[:8])
        if zh:
            who_text = _who_text(who, zh)
            lines.append(f"- {_park_name(code, zh)}收录的 {total} 个景点里，适合{' ' if who_text[0].isdigit() else ''}{who_text}的有 {len(ok)} 个" +
                         (f"（按必去和热度排）：{names}" if ok else ""))
        else:
            lines.append(f"- Of the {total} sights we list in {_park_name(code, zh)}, {len(ok)} suit {_who_text(who, zh)}" +
                         (f" (most popular first): {names}" if ok else ""))
    return lines


def safety_lines(text: str, parks: list[str], named: list[str], zh: bool) -> list[str]:
    hazards = {hazard["id"]: hazard for hazard in data()["hazards"]}
    wanted = [hazard for hazard, pattern in HAZARD_WORDS if pattern.search(text)]
    if not wanted:
        # 只问了“危不危险”：按点了名的景点、这座公园标的危险挑
        fit = data()["fit"]
        marks = [HAZARD_MAP[h] for a in named for h in (fit.get(a) or {}).get("hazards", []) if h in HAZARD_MAP]
        if not marks:
            marks = [hazard_id for hazard_id, hazard in hazards.items() if any(code in hazard["parks"] for code in parks)]
        wanted = list(dict.fromkeys(marks))
    lines = []
    for hazard_id in wanted[:2]:
        hazard = hazards[hazard_id]
        lang = hazard["zh" if zh else "en"]
        here = [hazard["parks"][code]["zh" if zh else "en"] for code in parks if code in hazard["parks"]]
        if zh:
            line = (f"- 安全 · {lang['title']}：{lang['what']} 怎么防：{'；'.join(lang['prevent'][:3])}。"
                    f"遇到了怎么办：{'；'.join(lang['if'][:3])}。")
            if here:
                line += "这座公园：" + "；".join(here) + "。"
        else:
            line = (f"- Safety · {lang['title']}: {lang['what']} Prevention: {' '.join(lang['prevent'][:3])} "
                    f"If it happens: {' '.join(lang['if'][:3])}")
            if here:
                line += " In this park: " + " ".join(here)
        lines.append(line)
    for code in parks[:2]:
        page = data()["safetyPages"].get(code)
        if page and lines:
            lines.append(f"- {_park_name(code, zh)}官方的安全页面：{page}" if zh else f"- {_park_name(code, zh)} official safety page: {page}")
    return lines


def dog_lines(parks: list[str], zh: bool) -> list[str]:
    where = ("、" if zh else ", ").join(f"{_park_name(code, zh)}：{data()['officialUrl'][code]}" if zh else
                                        f"{_park_name(code, zh)}: {data()['officialUrl'][code]}" for code in parks[:2] if code in data()["officialUrl"])
    if zh:
        lines = ["- 带狗（宠物）：网站还没整理每座公园具体哪些步道、景点能带狗。NPS 官网说国家公园欢迎宠物，"
                 "在开发区域（停车场、路边、营地一带）、许多步道和营地、部分住宿可以带；各公园规定不一样。"
                 "NPS 的 B.A.R.K. 原则：捡走狗粪、全程拴绳、别靠近野生动物、出发前查清楚哪里能去。"
                 "（来源：https://www.nps.gov/subjects/pets/index.htm）"]
        if where:
            lines.append(f"- 具体规定看官网的 Pets 页面（{where}）")
    else:
        lines = ["- Dogs (pets): the site hasn't compiled each park's pet rules yet. The NPS says national parks welcome pets "
                 "in developed areas, on many trails and campgrounds, and in some lodging; rules differ by park. "
                 "The NPS B.A.R.K. principles: Bag your pet's waste, Always leash your pet, Respect wildlife, Know where you can go. "
                 "(source: https://www.nps.gov/subjects/pets/index.htm)"]
        if where:
            lines.append(f"- Check the park's Pets page for specifics ({where})")
    return lines


def signal_lines(parks: list[str], zh: bool) -> list[str]:
    lines = []
    for code in parks[:2]:
        spots = data()["signal"].get(code) or []
        names = ("、" if zh else ", ").join(spot["nameZh" if zh else "nameEn"] for spot in spots[:5])
        if zh:
            lines.append(f"- 手机信号：网站没有{_park_name(code, zh)}整座公园的信号地图" +
                         (f"；景点说明里写了没信号的：{names}" if names else "；景点说明里没写到哪里没信号") + "。")
        else:
            lines.append(f"- Cell signal: the site has no coverage map for {_park_name(code, zh)}" +
                         (f"; sight notes mention no signal at: {names}" if names else "; no sight notes mention missing signal") + ".")
    lines.append("- 网站的行程页可以出发前按行程下载离线地图和景点照片，没信号也能打开看行程和地图。" if zh else
                 "- On the site's trip page you can download offline maps and photos for your route before you go, so the trip and map open without signal.")
    return lines


def restroom_lines(parks: list[str], zh: bool) -> list[str]:
    where = ("、" if zh else ", ").join(f"{_park_name(code, zh)}：{data()['officialUrl'][code]}" for code in parks[:2] if code in data()["officialUrl"])
    return [("- 厕所：网站还没整理各景点有没有厕所；可以看官网的地图和设施说明" + (f"（{where}）" if where else "") + "。") if zh else
            ("- Restrooms: the site doesn't list which stops have restrooms yet; check the park's official map and facilities pages" +
             (f" ({where})" if where else "") + ".")]


def short_name(name: str) -> str:
    """去掉“步道”“Trail”这种尾巴的名字（太短的不算，免得误认）"""
    short = SUFFIX.sub("", name).strip()
    return short if short != name and len(short) >= (6 if short.isascii() else 3) else ""


def lines(question: str, parks: list[str], named: list[str], party: dict | None, zh: bool,
          force: set[str] | None = None, lists: bool = True) -> tuple[list[str], list[str]]:
    """问题问到了这几件事就返回要附上的几行，和问到了哪几件（trace 用）。parks 是问题范围里的公园，named 是问题里点了名的景点 id"""
    topics = asked(question) | (force or set())
    if not topics:
        return [], []
    text = normalize(question)
    parks = [code for code in parks if code in data()["names"]]
    out: list[str] = []
    if "access" in topics:
        out += access_lines(text, parks, named, party or {}, zh, lists)
    if "safety" in topics:
        out += safety_lines(text, parks, named, zh)
    if "dog" in topics:
        out += dog_lines(parks, zh)
    if "signal" in topics:
        out += signal_lines(parks, zh)
    if "restroom" in topics:
        out += restroom_lines(parks, zh)
    return out, sorted(topics)

