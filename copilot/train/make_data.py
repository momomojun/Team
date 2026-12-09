"""造 Intake（从一句话里逐字摘条件）的微调数据：按网站的公园、机场目录和句式模板拼出用户的话，
拼的时候就知道每个片段是什么，所以正确答案是确定的，不用模型标注、不花额度。

  python copilot/train/make_data.py                    # 默认 6000 条，写到 copilot/train/data/
  python copilot/train/make_data.py --n 6000 --seed 7

不碰评测题：所有 eval/cases/*.jsonl 里用户说过的话都读进来，造出来的句子和其中任何一句一模一样、
或者字符 5-gram 重合度（Jaccard）≥ 0.5 的都扔掉，扔了多少写进 data/manifest.json。
输出格式是 chat 的三段（system 是线上用的 Intake 提示词，user 是这句话，assistant 是要输出的 JSON），
和 providers.OllamaProvider 发给模型的一样。12-07 为在学校集群上微调本机 Qwen4 准备的，见 README.md。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

from nps_copilot import catalog, prompts  # noqa: E402
from nps_copilot.intake import FIELDS, LIST_FIELDS  # noqa: E402
from nps_copilot.text import normalize  # noqa: E402

OUT = HERE / "data"

# ---------- 片段的说法（普通人会怎么说，中英各一套） ----------
DATES_ZH = ["明年5月", "10月中旬", "下个月", "6月10号", "7月初", "明年春天", "9月底", "12月", "春节的时候", "8月中", "11月第一周", "明年2月"]
DATES_EN = ["next June", "mid October", "in May", "July 14", "the first week of August", "late September", "over Christmas",
            "in early March", "next spring", "end of April", "in December"]
DURATION_ZH = ["3天", "五天", "一周", "4天3晚", "两天", "7天", "六天", "一天", "三天两晚"]
DURATION_EN = ["3 days", "five days", "a week", "4 nights", "two days", "a long weekend", "10 days", "one day"]
PARTY_ZH = ["带爸妈", "带两个孩子，一个5岁一个8岁", "我妈70多了", "推着婴儿车", "我老公坐轮椅", "不带老人", "带3岁的宝宝",
            "和爷爷奶奶一起", "带一个10岁的孩子", "我爸腿脚不太好"]
PARTY_EN = ["with my parents", "with our 6 and 9 year old", "my dad is 72", "with a stroller", "my wife uses a wheelchair",
            "with grandma", "with a toddler", "no kids", "with my 4-year-old"]
PREF_ZH = ["轻松一点", "别太累", "想多看几个地方", "不想住酒店，想住民宿", "想露营", "每天别开太久的车", "不想太早起", "节奏正常就行",
           "能拍照好看的", "不想走太多路"]
PREF_EN = ["nothing too crazy", "relaxed pace", "see as much as possible", "we'd like an Airbnb", "camping", "not too much driving",
           "normal pace", "we don't want to get up too early", "keep it easy"]
FILLER_ZH = ["", "我们第一次去，", "想问一下，", "麻烦帮我排一下，", "我们两个人，", "一家人想去玩，"]
FILLER_EN = ["", "first time going, ", "hi! ", "can you help? ", "it's just the two of us, ", "family trip: "]
TAIL_ZH = ["", "，谢谢", "，有什么推荐吗", "，帮我安排一下"]
TAIL_EN = ["", ", thanks", ", any tips?", ", can you plan it?"]
# 没有任何条件的话（只是在问）：什么都不该摘
EMPTY_ZH = ["能带狗吗", "里面有信号吗", "会不会有熊啊", "门票多少钱", "厕所好找吗", "冬天冷不冷", "要提前订吗", "好的谢谢"]
EMPTY_EN = ["can we bring the dog?", "is there cell signal?", "are there bears?", "how much is the ticket?", "ok thanks",
            "do we need to book ahead?", "is it cold in winter?"]


def cities() -> dict[str, tuple[str, str]]:
    """机场代码 → （中文城市名, 英文城市名）：英文用别名里第一个英文的（“Las Vegas”“Hilo”），中文去掉括号里的州名"""
    out = {}
    for airport in catalog.airports().values():
        english = next((alias for alias in airport.aliases if alias.isascii() and alias != airport.code and len(alias) > 3), None)
        city = re.sub(r"（.*?）|\(.*?\)", "", airport.city).strip()
        if city and english:
            out[airport.code] = (city, english)
    return out


def park_names() -> list[tuple]:
    """（中文名, 英文名, 常一起玩的公园, 常用机场, 别名）"""
    return sorted((park.name_zh, park.name_en, park.nearby, park.airports, park.aliases) for park in catalog.parks().values())


ZH_NUM = ["一", "两", "三", "四", "五", "六", "七", "八", "九", "十"]
MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
HOLIDAYS_ZH = ["下个月", "下下个月", "今年夏天", "暑假", "寒假", "国庆", "春节", "圣诞节", "感恩节", "明年春天", "五一", "这个周末"]
HOLIDAYS_EN = ["next month", "next summer", "over spring break", "Thanksgiving week", "Christmas", "this weekend", "Labor Day weekend",
               "Memorial Day weekend", "next fall"]
PACE_ZH = ["适中", "节奏适中", "轻松", "轻松点", "紧凑", "紧凑一点", "悠闲", "慢慢玩", "特种兵式", "不赶", "随意"]
PACE_EN = ["moderate", "relaxed", "packed", "go slow", "fast-paced", "easy pace", "chill", "nothing too packed", "leisurely"]
PARTY_ZH_MORE = ["带两个娃，3岁和6岁", "带个两岁半的", "老人家一起", "带我妈", "孩子7岁", "推婴儿车", "外婆坐轮椅", "带一岁的宝宝",
                 "就我们俩", "一家五口，有两个老人", "带孩子"]
PARTY_EN_MORE = ["with my in-laws in their 70s", "kids are 3 and 7", "with a baby", "my mom uses a walker", "two adults", "with the kids",
                 "grandpa is 80", "pushing a stroller"]


def date_zh(rng: random.Random) -> str:
    y, m, d = rng.choice([2026, 2027]), rng.randint(1, 12), rng.randint(1, 26)
    kind = rng.random()
    if kind < 0.3:
        return rng.choice([f"{y}年{m}月{d}日", f"{y}年{m}月{d}号", f"{m}月{d}日", f"{m}月{d}号", f"{y}-{m:02d}-{d:02d}", f"{m}/{d}"])
    if kind < 0.55:
        e = d + rng.randint(1, 6)
        forms = [f"{m}月{d}日到{m}月{e}日", f"{m}月{d}号到{e}号", f"{m}月{d}-{e}日", f"{m}月{d}日至{e}日", f"{y}年{m}月{d}日到{m}月{e}日"]
        if m < 12:
            forms.append(f"{m}月{rng.randint(27, 30)}日到{m + 1}月{rng.randint(1, 4)}日")
        return rng.choice(forms)
    if kind < 0.8:
        return rng.choice([f"{m}月", f"明年{m}月", f"{m}月份", f"{m}月初", f"{m}月中旬", f"{m}月底", f"{y}年{m}月"])
    return rng.choice(HOLIDAYS_ZH + DATES_ZH)


def date_en(rng: random.Random) -> str:
    y, m, d = rng.choice([2026, 2027]), rng.randint(1, 12), rng.randint(1, 26)
    name, short = MONTHS_EN[m - 1], MONTHS_EN[m - 1][:3]
    e = d + rng.randint(1, 6)
    kind = rng.random()
    if kind < 0.3:
        return rng.choice([f"{name} {d}, {y}", f"{name} {d}", f"{d} {name}", f"{m}/{d}", f"{y}-{m:02d}-{d:02d}", f"{short} {d}"])
    if kind < 0.55:
        forms = [f"{name} {d}-{e}", f"{name} {d} to {name} {e}", f"{name} {d} to {e}", f"{short} {d}–{e}, {y}"]
        if m < 12:
            forms.append(f"{name} {rng.randint(27, 30)} - {MONTHS_EN[m]} {rng.randint(1, 4)}")
        return rng.choice(forms)
    if kind < 0.8:
        return rng.choice([name, f"mid-{name}", f"early {name}", f"late {name}", f"{name} {y}", f"next {name}"])
    return rng.choice(HOLIDAYS_EN + DATES_EN)


def duration_zh(rng: random.Random) -> str:
    n = rng.randint(1, 10)
    return rng.choice([f"{n}天", f"{ZH_NUM[n - 1]}天", f"{n}天{max(1, n - 1)}晚", f"{ZH_NUM[n - 1]}天{ZH_NUM[max(0, n - 2)]}晚", f"{n}晚",
                       "一周", "一个星期", "两周", "十天"] + DURATION_ZH)


def duration_en(rng: random.Random) -> str:
    n = rng.randint(1, 10)
    words = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
    return rng.choice([f"{n} days", f"{words[n - 1]} days", f"{n} nights", f"{n}-day", "a week", "a long weekend", "two weeks"] + DURATION_EN)


def name_of(aliases: tuple[str, ...], fallback: str, zh: bool, rng: random.Random) -> str:
    """多半用标准名，偶尔用别名（繁体、各地叫法、俗称、机场代码）"""
    pool = [a for a in aliases if (not a.isascii()) == zh or (a.isascii() and a.isupper() and len(a) == 3)]
    return rng.choice(pool) if pool and rng.random() < 0.35 else fallback


def origin_parts(rng: random.Random, zh: bool, city: str, other: str | None) -> tuple[str, str, str | None]:
    """（说法, origin, destination）：destination 只在说了另一个城市回程时填（提示词的规定）"""
    if other:
        forms = ([(f"{city}进{other}出", city, other), (f"从{city}进，{other}出", city, other), (f"{city}飞进去，{other}飞回来", city, other)]
                 if zh else [(f"{city} in, {other} out", city, other), (f"into {city} and out of {other}", city, other),
                             (f"flying into {city}, home from {other}", city, other)])
        return rng.choice(forms)
    forms = ([f"从{city}出发", f"{city}进出", f"飞{city}", f"落地{city}", f"从{city}飞", f"在{city}租车", f"{city}出发"] if zh
             else [f"flying into {city}", f"fly in and out of {city}", f"from {city}", f"starting in {city}", f"round trip from {city}",
                   f"landing in {city}", f"out of {city}"])
    return rng.choice(forms), city, None


def hans_to_hant() -> dict[str, str]:
    table = json.loads((ROOT / "contracts" / "hant-to-hans.json").read_text(encoding="utf-8"))
    out: dict[str, str] = {}
    for hant, hans in table.items():
        if len(hant) == 1 and len(hans) == 1:
            out.setdefault(hans, hant)
    return out


def build(rng: random.Random, parks: list, places: dict, to_hant: dict[str, str]) -> tuple[str, dict]:
    """拼一句话，返回（原话, 正确的 JSON）。每个片段都是原话里的子串。
    12-09 第二版：第一版日期只有“明年5月”这类说法，训完以后带年份的完整日期、日期段都漏摘（见 RESULTS.md），这版说法多得多"""
    zh = rng.random() < 0.5
    mixed = zh and rng.random() < 0.15  # 中文句子里夹英文的公园名、城市、天数（“下个月 Yosemite 3 days，从 SFO 出发”）
    label: dict = {key: [] for key in LIST_FIELDS} | {"duration": None, "origin": None, "destination": None}
    if rng.random() < 0.07:
        return rng.choice(EMPTY_ZH if zh else EMPTY_EN), label
    parts: list[str] = []
    first = rng.choice(parks)
    chosen = [first]
    if first[2] and rng.random() < 0.25:
        by_code = {park.code: park for park in catalog.parks().values()}
        other = by_code.get(rng.choice(first[2]))
        if other:
            chosen.append((other.name_zh, other.name_en, other.nearby, other.airports, other.aliases))
    use_zh = zh and not mixed
    names = [name_of(p[4], p[0] if use_zh else p[1], use_zh, rng) for p in chosen]
    if zh:
        joined = rng.choice(["和", "、", "加", "跟"]).join(names)
        park_text = rng.choice(["想去{}", "去{}", "{}玩", "{}", "想看看{}", "打算去{}", "{}自驾"]).format(joined)
    else:
        joined = " and ".join(names)
        park_text = rng.choice(["we want to go to {}", "visit {}", "going to {}", "{} trip", "{}", "planning {}"]).format(joined)
    label["parks"] = names
    parts.append(park_text)
    if rng.random() < 0.75:
        date = date_en(rng) if (not zh or (mixed and rng.random() < 0.5)) else date_zh(rng)
        label["dates"] = [date]
        parts.append(f"in {date}" if not zh and not any(ch.isdigit() for ch in date) and date[0].isupper() and rng.random() < 0.5 else date)
    if rng.random() < 0.7:
        duration = duration_en(rng) if (not zh or (mixed and rng.random() < 0.6)) else duration_zh(rng)
        label["duration"] = duration
        parts.append(f"玩{duration}" if zh and not duration.isascii() and rng.random() < 0.3 else duration)
    if rng.random() < 0.65:
        near = [code for code in first[3] if code in places]
        code = rng.choice(near) if near and rng.random() < 0.8 else rng.choice(sorted(places))
        city_zh = zh and not mixed
        city = name_of(catalog.airports()[code].aliases, places[code][0 if city_zh else 1], city_zh, rng)
        other = None
        if rng.random() < 0.15:
            code2 = rng.choice([c for c in sorted(places) if c != code])
            other = places[code2][0 if city_zh else 1]
        text, label["origin"], label["destination"] = origin_parts(rng, zh, city, other)
        parts.append(text)
    if rng.random() < 0.45:
        party = rng.choice(PARTY_ZH + PARTY_ZH_MORE if zh else PARTY_EN + PARTY_EN_MORE)
        label["party"] = [party]
        parts.append(party)
    if rng.random() < 0.5:
        prefs = rng.sample(PREF_ZH + PACE_ZH if use_zh else PREF_EN + PACE_EN, k=1 if rng.random() < 0.8 else 2)
        label["preferences"] = prefs
        parts.extend(prefs)
    if rng.random() < 0.12 and len(parts) > 1:
        # 多轮对话里回追问的那种短句：只说一样（“3天”“从盐湖城出发”“轻松点”），别的字段都空
        piece = parts[rng.randrange(1, len(parts))]
        label = {key: ([v for v in label[key] if v in piece] if key in LIST_FIELDS
                       else (label[key] if label[key] and label[key] in piece else None)) for key in FIELDS}
        message = piece
    else:
        head, rest = (parts[0], parts[1:]) if rng.random() < 0.7 else (None, parts[:])
        rng.shuffle(rest)
        ordered = ([head] if head else []) + rest
        seps = ["，", "，", "、", " ", "。"] if zh else [", ", ", ", " ", "; "]
        message = ordered[0]
        for piece in ordered[1:]:
            message += rng.choice(seps) + piece
        message = rng.choice(FILLER_ZH if zh else FILLER_EN) + message + rng.choice(TAIL_ZH if zh else TAIL_EN)
    if zh and rng.random() < 0.12:
        # 繁体整句：原话和标注一起转，片段仍是原话的子串
        def conv(text: str) -> str:
            return "".join(to_hant.get(ch, ch) for ch in text)
        message = conv(message)
        label = {key: ([conv(v) for v in value] if key in LIST_FIELDS else (conv(value) if value else None)) for key, value in label.items()}
    for key in FIELDS:
        values = label[key] if key in LIST_FIELDS else ([label[key]] if label[key] else [])
        assert all(value in message for value in values), (message, key, values)
    return message, label


def grams(text: str, n: int = 5) -> set[str]:
    text = re.sub(r"\s+", "", normalize(text).lower())
    return {text[i:i + n] for i in range(max(1, len(text) - n + 1))}


def eval_texts() -> list[str]:
    """所有评测题里用户说过的话（单句的 text，多轮的每一轮 user）"""
    out = []
    for path in sorted((ROOT / "eval" / "cases").glob("*.jsonl")):
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            case = json.loads(line)
            for key in ("text", "message", "question", "user"):
                if isinstance(case.get(key), str):
                    out.append(case[key])
            for turn in case.get("turns", []) or []:
                if isinstance(turn, dict) and isinstance(turn.get("user"), str):
                    out.append(turn["user"])
            for turn in case.get("messages", []) or []:
                if isinstance(turn, str):
                    out.append(turn)
    return out


class LeakGuard:
    def __init__(self, texts: list[str], threshold: float = 0.5):
        self.exact = {normalize(text).lower().strip() for text in texts}
        self.grams = [grams(text) for text in texts if len(text) >= 6]
        self.threshold = threshold

    def leaks(self, message: str) -> bool:
        if normalize(message).lower().strip() in self.exact:
            return True
        mine = grams(message)
        for other in self.grams:
            union = len(mine | other)
            if union and len(mine & other) / union >= self.threshold:
                return True
        return False


def example(system: str, message: str, label: dict) -> dict:
    answer = json.dumps({key: label[key] for key in FIELDS}, ensure_ascii=False)
    return {"messages": [{"role": "system", "content": system}, {"role": "user", "content": message},
                         {"role": "assistant", "content": answer}]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--n", type=int, default=6000, help="要多少条（去重、去掉和评测题像的以后）")
    parser.add_argument("--seed", type=int, default=12)
    parser.add_argument("--val", type=float, default=0.05, help="留多少比例做验证")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    rng = random.Random(args.seed)
    system = prompts.load("intake")
    guard = LeakGuard(eval_texts())
    parks, places, to_hant = park_names(), cities(), hans_to_hant()
    seen: set[str] = set()
    rows: list[dict] = []
    dropped = {"duplicate": 0, "looks_like_eval": 0}
    tries = 0
    while len(rows) < args.n and tries < args.n * 20:
        tries += 1
        message, label = build(rng, parks, places, to_hant)
        key = normalize(message).lower()
        if key in seen:
            dropped["duplicate"] += 1
            continue
        if guard.leaks(message):
            dropped["looks_like_eval"] += 1
            continue
        seen.add(key)
        rows.append(example(system.text, message, label))
    rng.shuffle(rows)
    n_val = max(1, int(len(rows) * args.val))
    args.out.mkdir(parents=True, exist_ok=True)
    for name, part in (("val.jsonl", rows[:n_val]), ("train.jsonl", rows[n_val:])):
        (args.out / name).write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in part), encoding="utf-8", newline="\n")
    manifest = {"task": "intake", "prompt": system.id, "prompt_sha": system.sha, "seed": args.seed, "train": len(rows) - n_val, "val": n_val,
                "dropped": dropped, "eval_texts_checked": len(guard.exact),
                "sha256": {name: hashlib.sha256((args.out / name).read_bytes()).hexdigest() for name in ("train.jsonl", "val.jsonl")}}
    (args.out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(manifest, ensure_ascii=False))


if __name__ == "__main__":
    main()
