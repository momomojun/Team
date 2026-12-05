"""用户反馈（12-04，数据飞轮的第一步）：用户说这一轮不对 → 后台看得到 → 写成评测题 → 修好 → 门禁 → 看点踩少了没有。

两种来源，都按（会话号, 第几轮）对上运行日志里的那一轮：
- 用户点的：每条回复下面的 👍 👎，点踩时选原因（REASONS）、可以写一句；
- 从行为看出来的（SIGNALS），用户什么都不用做：
  - corrected：下一句是“不对”“我说的是……”“that's not what I meant”（这里在收到那句话时记，算到上一轮头上）；
  - edited_after：Copilot 排完以后十几分钟里，用户自己删景点、挪景点、换住处（网站记）；
  - retry：出错以后点了“再试一次”；client_error：网页这边连不上、出错、被限流（网站记，连不上时这一条也送不到）；
  - abandoned：追问了、用户没再回（不另外存，后台按日志算：会话最后一轮是追问、已经过了 30 分钟；回答问题的那一轮不算）。

反馈存在运行日志旁边的 feedback/<日期>.jsonl（Modal 上在 Volume 里），一行一条。只存这一轮的原话、回复的开头、选的原因和那一句；
不存邮箱、不要登录。后台的“用户反馈”按版本统计，列出每一条，能复制成评测题的草稿（先写期望再跑，见 GUIDE.md 的“加评测样例”）。
"""
from __future__ import annotations

import datetime as dt
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from . import __version__
from .pipeline import RUNS

VERSION = f"copilot/{__version__}"
REASONS = ("misread", "bad_plan", "wrong_answer", "slow", "other")
SIGNALS = ("corrected", "edited_after", "retry", "client_error")
EDITS = ("remove", "move", "skip", "lodging", "add", "other")
# 下一句一开口就在纠正上一轮：中文要在句首（“不是很远吧”不算），英文的几种说法在哪都算
CORRECTION = re.compile(
    r"^\s*(不对|不是的?[，,。！!]|不是这个|不是我要的|错了|搞错了|我说的是|我的意思是|我是说)|"
    r"\b(that'?s not (what|right)|not what i (meant|asked|said)|i meant\b|no,? i said|you got it wrong|that'?s wrong)",
    re.I,
)
ABANDON_AFTER = dt.timedelta(minutes=30)
LIMITS = {"note": 500, "said": 600, "reply": 1500, "detail": 120, "session": 64}


def _dir(runs: Path) -> Path:
    return runs / "feedback"


def _clean(text: object, limit: int) -> str:
    return str(text or "").strip()[:limit]


def record(event: dict, runs: Path = RUNS) -> dict | None:
    """核对一条反馈、写进当天的反馈日志；不像样的（没有会话号、评价和信号都没有、原因不认识）返回 None"""
    session = _clean(event.get("session"), LIMITS["session"])
    rating = event.get("rating")
    signal = event.get("signal")
    if not session or (rating not in ("up", "down") and signal not in SIGNALS) or (rating and signal):
        return None
    turn = event.get("turn")
    if turn is not None and (not isinstance(turn, int) or not 0 < turn < 10_000):
        return None
    reasons = [reason for reason in event.get("reasons") or [] if reason in REASONS] if rating == "down" else []
    out = {
        "at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "version": VERSION,
        "session": session,
        "turn": turn,
        **({"rating": rating, "reasons": reasons, "note": _clean(event.get("note"), LIMITS["note"])} if rating else {}),
        **({"signal": signal, "detail": _clean(event.get("detail"), LIMITS["detail"])} if signal else {}),
        "said": _clean(event.get("said"), LIMITS["said"]),
        "reply": _clean(event.get("reply"), LIMITS["reply"]),
    }
    folder = _dir(runs)
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / f"{dt.date.today().isoformat()}.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(out, ensure_ascii=False) + "\n")
    return out


def note_correction(session: str, previous_turn: int, message: str, runs: Path = RUNS) -> dict | None:
    """收到的这句话是在纠正上一轮（“不对，我说的是……”）：给上一轮记一条 corrected"""
    if previous_turn < 1 or not CORRECTION.search(message or ""):
        return None
    return record({"session": session, "turn": previous_turn, "signal": "corrected", "said": message}, runs)


def load(days: int, runs: Path = RUNS) -> list[dict]:
    since = dt.date.today() - dt.timedelta(days=days - 1)
    events = []
    for path in sorted(_dir(runs).glob("*.jsonl")):
        try:
            if dt.date.fromisoformat(path.stem) < since:
                continue
        except ValueError:
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                events.append(json.loads(line))
    return events


def _when(at: str | None) -> dt.datetime | None:
    try:
        return dt.datetime.fromisoformat(at) if at else None
    except ValueError:
        return None


def summary(rows: list[dict], events: list[dict], now: dt.datetime | None = None, limit: int = 40) -> dict:
    """后台用：按版本的轮数、👍 👎、点踩比例、各种信号的次数；最近的反馈（带这一趟前面说过的话和评测题草稿）"""
    now = now or dt.datetime.now().astimezone()
    by_turn = {(row.get("session"), row.get("turn")): row for row in rows}
    sessions: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        sessions[row.get("session")].append(row)
    for turns in sessions.values():
        turns.sort(key=lambda row: row.get("turn") or 0)

    versions: dict[str, dict] = {}

    def bucket(version: str | None) -> dict:
        return versions.setdefault(version or "?", {"turns": 0, "up": 0, "down": 0, "reasons": Counter(), "signals": Counter()})

    for row in rows:
        bucket(row.get("version"))["turns"] += 1

    # 追问了、30 分钟没再回：按日志算，放进列表时当成一条信号
    abandoned = []
    for session, turns in sessions.items():
        last = turns[-1]
        at = _when(last.get("at"))
        # 这一轮是在回答问题（回答完 Copilot 习惯再问一句“打算什么时候去？”）：问完就走很正常，不算
        if last.get("status") == "needs_input" and not last.get("qa") and at and now - at > ABANDON_AFTER:
            abandoned.append({"at": last.get("at"), "version": last.get("version"), "session": session, "turn": last.get("turn"),
                              "signal": "abandoned", "detail": "", "said": last.get("message") or "", "reply": ""})

    for event in [*events, *abandoned]:
        row = by_turn.get((event.get("session"), event.get("turn")))
        target = bucket((row or {}).get("version") or event.get("version"))
        if event.get("rating") in ("up", "down"):
            target[event["rating"]] += 1
            target["reasons"].update(event.get("reasons") or [])
        if event.get("signal"):
            target["signals"][event["signal"]] += 1

    table = {}
    for version, item in versions.items():
        rated = item["up"] + item["down"]
        table[version] = {
            "turns": item["turns"], "up": item["up"], "down": item["down"],
            "down_rate": round(item["down"] / rated, 3) if rated else None,
            "reasons": dict(item["reasons"]), "signals": dict(item["signals"]),
        }

    recent = []
    for event in sorted([*events, *abandoned], key=lambda event: event.get("at") or "", reverse=True)[:limit]:
        session, turn = event.get("session"), event.get("turn")
        row = by_turn.get((session, turn)) or {}
        history = [item.get("message") or "" for item in sessions.get(session, []) if turn is None or (item.get("turn") or 0) <= turn]
        recent.append({
            **{key: event.get(key) for key in ("at", "session", "turn", "rating", "reasons", "note", "signal", "detail")},
            "version": row.get("version") or event.get("version"),
            "said": event.get("said") or row.get("message") or "",
            "reply": event.get("reply") or "",
            "status": row.get("status"), "latency_ms": row.get("latency_ms"),
            "history": history,
            "draft": draft(event, row, history) if history else None,
        })
    return {"versions": table, "recent": recent, "total": len(events) + len(abandoned)}


def draft(event: dict, row: dict, history: list[str]) -> dict:
    """评测题的草稿（和 eval/cases/live-v1.jsonl 一样的格式）：这一趟说过的话按顺序一句一轮，期望留空，
    最后一轮写明要补什么。先把期望写好、提交，再第一次跑（GUIDE.md 的“加评测样例”）"""
    label = event.get("signal") or "/".join(event.get("reasons") or []) or event.get("rating") or ""
    day = (event.get("at") or "")[:10]
    turns = [{"user": message, "expect": {}} for message in history]
    turns[-1]["expect"] = {"TODO": "写这一轮应该怎样（status、say_any、not_say、parks_set……）"}
    return {
        "id": f"F{day.replace('-', '')}-{(event.get('session') or '')[:6]}-{event.get('turn') or 0}",
        "reference": row.get("reference_date") or day,
        "note": f"{day} 用户反馈（{label}）{('：' + event['note']) if event.get('note') else ''}",
        "turns": turns,
    }


EXPECT_KEYS = (
    "status", "say", "say_any", "not_say", "request", "parks_set",
    "plan_has", "plan_lacks", "night", "fresh", "options_include", "options_min", "has_parks", "steps_has",
)


def validate_case(case: dict) -> list[str]:
    """检查从反馈草稿导出的评测样例是否写全了期望、不含未处理的 TODO"""
    problems: list[str] = []
    if not isinstance(case.get("id"), str) or not case["id"].strip():
        problems.append("缺少 id")
    turns = case.get("turns")
    if not isinstance(turns, list) or not turns:
        problems.append("缺少 turns")
        return problems
    for index, turn in enumerate(turns, 1):
        if not isinstance(turn, dict) or not isinstance(turn.get("user"), str) or not turn["user"].strip():
            problems.append(f"第 {index} 轮缺少 user")
        expect = turn.get("expect")
        if not isinstance(expect, dict):
            problems.append(f"第 {index} 轮缺少 expect")
            continue
        if "TODO" in expect:
            problems.append(f"第 {index} 轮的 expect 还留着 TODO")
        unknown = [key for key in expect if key not in EXPECT_KEYS]
        if unknown:
            problems.append(f"第 {index} 轮有不认识的期望字段：{', '.join(unknown)}")
    last_expect = turns[-1].get("expect") if isinstance(turns[-1], dict) else None
    if isinstance(last_expect, dict) and not any(key in EXPECT_KEYS for key in last_expect):
        problems.append("最后一轮至少要写一项期望（status、say_any、parks_set……）")
    return problems


def promote(cases: list[dict], path: Path) -> int:
    """把补好期望的反馈评测草稿追加到评测集文件（按 id 去重，有未删 TODO 直接报错）"""
    for case in cases:
        problems = validate_case(case)
        if problems:
            raise ValueError(f"{case.get('id') or '?'}: {'；'.join(problems)}")
    existing: set[str] = set()
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                existing.add(json.loads(line)["id"])
    added = [case for case in cases if case["id"] not in existing]
    if not added:
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        for case in added:
            handle.write(json.dumps(case, ensure_ascii=False) + "\n")
    return len(added)

