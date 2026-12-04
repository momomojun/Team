"""用户反馈（数据飞轮第一步）：点的 👍 👎、看出来的信号，按会话号和第几轮对上运行日志；后台的统计和评测题草稿"""
import datetime as dt
import json

import pytest

from nps_copilot import feedback, guard


def lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def test_record_keeps_only_well_formed_feedback(tmp_path):
    ok = feedback.record({"session": "abc", "turn": 2, "rating": "down", "reasons": ["bad_plan", "made_up"], "note": "太赶了",
                          "said": "6月去优胜美地", "reply": "x" * 5000}, tmp_path)
    assert ok["reasons"] == ["bad_plan"]  # 不认识的原因丢掉
    assert len(ok["reply"]) == feedback.LIMITS["reply"]
    assert feedback.record({"session": "abc", "turn": 2, "rating": "meh"}, tmp_path) is None
    assert feedback.record({"session": "", "turn": 2, "rating": "up"}, tmp_path) is None
    assert feedback.record({"session": "abc", "turn": 2, "rating": "up", "signal": "retry"}, tmp_path) is None  # 评价和信号只能有一个
    assert feedback.record({"session": "abc", "turn": -1, "rating": "up"}, tmp_path) is None
    assert feedback.record({"session": "abc", "signal": "edited_after", "detail": "remove"}, tmp_path)["signal"] == "edited_after"
    saved = lines(next((tmp_path / "feedback").glob("*.jsonl")))
    assert [item.get("rating") or item.get("signal") for item in saved] == ["down", "edited_after"]


@pytest.mark.parametrize("message", ["不对，我说的是 7 月", "我的意思是只去锡安", "不是这个，是大提顿", "No, I said July", "that's not what I meant"])
def test_corrections_are_flagged_on_the_previous_turn(tmp_path, message):
    event = feedback.note_correction("abc", 3, message, tmp_path)
    assert event["signal"] == "corrected" and event["turn"] == 3 and event["said"] == message


@pytest.mark.parametrize("message", ["不是很远吧？", "6月去优胜美地", "is it far?", "not too busy please"])
def test_ordinary_messages_are_not_corrections(tmp_path, message):
    assert feedback.note_correction("abc", 3, message, tmp_path) is None
    assert feedback.note_correction("abc", 0, "不对，我说的是 7 月", tmp_path) is None  # 第一轮之前没有可纠正的


def test_summary_counts_by_version_and_builds_a_draft():
    now = dt.datetime(2026, 12, 4, 12, 0, tzinfo=dt.timezone.utc)
    rows = [
        {"session": "s1", "turn": 1, "version": "copilot/0.7.3", "message": "6月去优胜美地4天", "status": "planned",
         "at": "2026-12-04T10:00:00+00:00", "reference_date": "2026-12-04"},
        {"session": "s1", "turn": 2, "version": "copilot/0.7.3", "message": "第二天轻松一点", "status": "planned",
         "at": "2026-12-04T10:01:00+00:00", "reference_date": "2026-12-04"},
        # 追问了、一个多小时没回：算没回完
        {"session": "s2", "turn": 1, "version": "copilot/0.7.3", "message": "我想去国家公园", "status": "needs_input",
         "at": "2026-12-04T10:30:00+00:00", "reference_date": "2026-12-04"},
        # 只是问了个问题、答完 Copilot 又问一句：用户走了不算没回完
        {"session": "s4", "turn": 1, "version": "copilot/0.7.3", "message": "天使降临怎么抽签", "status": "needs_input",
         "at": "2026-12-04T10:30:00+00:00", "reference_date": "2026-12-04", "qa": [{"mode": "agent"}]},
        {"session": "s3", "turn": 1, "version": "copilot/0.7.2", "message": "锡安3天", "status": "planned",
         "at": "2026-12-04T11:50:00+00:00", "reference_date": "2026-12-04"},
    ]
    events = [
        {"at": "2026-12-04T10:02:00+00:00", "session": "s1", "turn": 2, "rating": "down", "reasons": ["bad_plan"], "note": "还是太满"},
        {"at": "2026-12-04T10:03:00+00:00", "session": "s1", "turn": 1, "rating": "up", "reasons": []},
        {"at": "2026-12-04T11:55:00+00:00", "session": "s3", "turn": 1, "signal": "edited_after", "detail": "remove"},
    ]
    out = feedback.summary(rows, events, now=now)
    v73, v72 = out["versions"]["copilot/0.7.3"], out["versions"]["copilot/0.7.2"]
    assert (v73["turns"], v73["up"], v73["down"], v73["down_rate"]) == (4, 1, 1, 0.5)
    assert v73["reasons"] == {"bad_plan": 1} and v73["signals"] == {"abandoned": 1}
    assert v72["signals"] == {"edited_after": 1} and v72["down_rate"] is None
    assert out["total"] == 4
    down = next(item for item in out["recent"] if item.get("rating") == "down")
    assert down["history"] == ["6月去优胜美地4天", "第二天轻松一点"] and down["said"] == "第二天轻松一点"
    assert [turn["user"] for turn in down["draft"]["turns"]] == ["6月去优胜美地4天", "第二天轻松一点"]
    assert "TODO" in down["draft"]["turns"][-1]["expect"] and down["draft"]["reference"] == "2026-12-04"
    assert down["draft"]["id"] == "F20261204-s1-2" and "还是太满" in down["draft"]["note"]


def test_feedback_has_its_own_rate_limit():
    assert guard.kind_of("POST", "/feedback") == "feedback"
    assert "feedback" in guard.limits()


def test_feedback_endpoint_and_turn_in_replies(monkeypatch, tmp_path):
    pytest.importorskip("fastapi")
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    from nps_copilot import api
    from nps_copilot.pipeline import Reply
    from nps_copilot.providers import ScriptedProvider

    monkeypatch.delenv("COPILOT_TOKEN", raising=False)
    monkeypatch.setattr(guard, "limiter", guard.Limiter())
    monkeypatch.setattr(api, "copilot_graph", lambda: None)
    monkeypatch.setattr(api, "chat_provider", lambda: ScriptedProvider([]))
    monkeypatch.setattr(feedback, "RUNS", tmp_path)
    monkeypatch.setattr(feedback.record, "__defaults__", (tmp_path,))
    monkeypatch.setattr(feedback.note_correction, "__defaults__", (tmp_path,))

    def fake_turn(session, text):
        session.turn += 1
        return Reply("planned", "排好了", None, None, None, {"turn": session.turn})

    monkeypatch.setattr(api, "run_turn", fake_turn)
    client = TestClient(api.app)
    session = client.post("/sessions", json={"reference_date": "2026-12-04"}).json()["session"]
    first = client.post(f"/sessions/{session}/messages", json={"text": "6月去优胜美地"}).json()
    assert first["turn"] == 1
    # 下一句在纠正：给第 1 轮记一条
    client.post(f"/sessions/{session}/messages", json={"text": "不对，我说的是 7 月"})
    assert client.post("/feedback", json={"session": session, "turn": 2, "rating": "down", "reasons": ["misread"]}).json() == {"ok": True}
    assert client.post("/feedback", json={"session": session, "turn": 2, "rating": "great"}).status_code == 400
    saved = lines(next((tmp_path / "feedback").glob("*.jsonl")))
    assert [(item["turn"], item.get("signal") or item.get("rating")) for item in saved] == [(1, "corrected"), (2, "down")]
