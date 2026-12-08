"""造 Intake（从一句话里逐字摘条件）的微调数据：按网站的公园、机场目录和句式模板拼出用户的话，
拼的时候就知道每个片段是什么，所以正确答案是确定的，不用模型标注、不花额度。

  python copilot/train/make_data.py                    # 默认 3000 条，写到 copilot/train/data/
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


def park_names() -> list[tuple[str, str, tuple[str, ...], tuple[str, ...]]]:
    """（中文名, 英文名, 常一起玩的公园, 常用机场）"""
    return sorted((park.name_zh, park.name_en, park.nearby, park.airports) for park in catalog.parks().values())


def build(rng: random.Random, parks: list[tuple[str, str, tuple[str, ...], tuple[str, ...]]], places: dict[str, tuple[str, str]]) -> tuple[str, dict]:
    """拼一句话，返回（原话, 正确的 JSON）。每个片段都是原话里的子串"""
    zh = rng.random() < 0.5
    label: dict = {key: [] for key in LIST_FIELDS} | {"duration": None, "origin": None, "destination": None}
    if rng.random() < 0.08:
        return rng.choice(EMPTY_ZH if zh else EMPTY_EN), label
    parts: list[str] = []
    first = rng.choice(parks)
    chosen = [first]
    if first[2] and rng.random() < 0.25:
        # 两座公园的：挑常一起玩的（“锡安和布莱斯”），不挑八竿子打不着的
        by_code = {park.code: park for park in catalog.parks().values()}
        other = by_code.get(rng.choice(first[2]))
        if other:
            chosen.append((other.name_zh, other.name_en, other.nearby, other.airports))
    names = [p[0] if zh else p[1] for p in chosen]
    label["parks"] = names
    joined = "和".join(names) if zh else " and ".join(names)
    parts.append((f"想去{joined}" if zh else f"we want to go to {joined}"))
    if rng.random() < 0.7:
        date = rng.choice(DATES_ZH if zh else DATES_EN)
        label["dates"] = [date]
        parts.append(date)
    if rng.random() < 0.7:
        duration = rng.choice(DURATION_ZH if zh else DURATION_EN)
        label["duration"] = duration
        parts.append(duration)
    if rng.random() < 0.6:
        # 多半从这座公园的常用机场出发（“去黄石，从盐湖城出发”），偶尔随便一个城市
        near = [code for code in first[3] if code in places]
        code = rng.choice(near) if near and rng.random() < 0.8 else rng.choice(sorted(places))
        city = places[code][0 if zh else 1]
        label["origin"] = city
        parts.append(f"从{city}出发" if zh else f"flying into {city}")
        if rng.random() < 0.15:
            other = places[rng.choice([c for c in sorted(places) if places[c][0 if zh else 1] != city])][0 if zh else 1]
            label["destination"] = other
            parts.append(f"最后从{other}飞回去" if zh else f"flying home from {other}")
    if rng.random() < 0.45:
        party = rng.choice(PARTY_ZH if zh else PARTY_EN)
        label["party"] = [party]
        parts.append(party)
    if rng.random() < 0.45:
        pref = rng.choice(PREF_ZH if zh else PREF_EN)
        label["preferences"] = [pref]
        parts.append(pref)
    head = parts[0]
    rest = parts[1:]
    rng.shuffle(rest)
    sep = "，" if zh else ", "
    filler = rng.choice(FILLER_ZH if zh else FILLER_EN)
    tail = rng.choice(TAIL_ZH if zh else TAIL_EN)
    message = filler + sep.join([head, *rest]) + tail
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
    parser.add_argument("--n", type=int, default=3000, help="要多少条（去重、去掉和评测题像的以后）")
    parser.add_argument("--seed", type=int, default=12)
    parser.add_argument("--val", type=float, default=0.05, help="留多少比例做验证")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    rng = random.Random(args.seed)
    system = prompts.load("intake")
    guard = LeakGuard(eval_texts())
    parks, places = park_names(), cities()
    seen: set[str] = set()
    rows: list[dict] = []
    dropped = {"duplicate": 0, "looks_like_eval": 0}
    tries = 0
    while len(rows) < args.n and tries < args.n * 20:
        tries += 1
        message, label = build(rng, parks, places)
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
