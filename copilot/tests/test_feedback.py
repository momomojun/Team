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


def test_validate_and_promote_feedback_drafts(tmp_path):
    now = dt.datetime(2026, 12, 4, 12, 0, tzinfo=dt.timezone.utc)
    rows = [{"session": "s1", "turn": 1, "version": "copilot/0.7.4", "message": "6月去优胜美地4天", "status": "planned",
             "at": "2026-12-04T10:00:00+00:00", "reference_date": "2026-12-04"}]
    events = [{"at": "2026-12-04T10:02:00+00:00", "session": "s1", "turn": 1, "rating": "down", "reasons": ["bad_plan"]}]
    draft = feedback.summary(rows, events, now=now)["recent"][0]["draft"]

    # 未删除 TODO 的草稿不允许合入评测门禁
    target = tmp_path / "feedback-v1.jsonl"
    with pytest.raises(ValueError, match="TODO"):
        feedback.promote([draft], target)

    completed = {**draft, "turns": [{"user": "6月去优胜美地4天", "expect": {"status": "planned", "parks_set": ["yose"]}}]}
    assert feedback.promote([completed], target) == 1
    assert feedback.promote([completed], target) == 0  # 按 id 去重
    promoted = lines(target)
    assert len(promoted) == 1 and promoted[0]["id"] == draft["id"]


def test_feedback_flywheel_regression_cases_pass_in_session(tmp_path):
    """闭环门禁：由真实网页反馈/试跑问题沉淀的 feedback-v1.jsonl 在完整 Session + 真行程引擎上全部通过"""
    import shutil
    import sys

    if shutil.which("node") is None:
        pytest.skip("需要 Node 24")

    from conftest import ROOT, extraction
    eval_dir = ROOT / "copilot" / "eval"
    if str(eval_dir) not in sys.path:
        sys.path.insert(0, str(eval_dir))
    import conversation  # noqa: E402
    from nps_copilot.providers import ScriptedProvider  # noqa: E402

    cases_path = eval_dir / "cases" / "feedback-v1.jsonl"
    cases = {case["id"]: case for case in lines(cases_path)}
    assert {"F20261202-day2-2", "F20261203-sunroad-1", "F20261204-correct-2"} <= set(cases)

    # 1) 第二天轻松一点：不改整趟节奏
    p1 = ScriptedProvider([
        {"actions": [{"type": "conditions"}]},
        extraction(parks=["优胜美地"], dates=["2027年6月10日"], duration="4天", origin="弗雷斯诺", preferences=["节奏适中"]),
        {"actions": [{"type": "conditions"}]},
        extraction(preferences=["轻松一点"]),
    ])
    r1 = conversation.run_case(cases["F20261202-day2-2"], p1)
    assert r1["ok"], r1

    # 2) Going-to-the-Sun Road 中的 Sun 不误判为星期天
    p2 = ScriptedProvider([
        {"actions": [{"type": "conditions"}]},
        extraction(parks=["Glacier National Park"], dates=["July 2027"], duration="4 days", origin="Kalispell", preferences=["relaxed"]),
    ])
    r2 = conversation.run_case(cases["F20261203-sunroad-1"], p2)
    assert r2["ok"], r2

    # 3) 纠正信号触发 + 月份从 6 月改到 7 月
    assert feedback.note_correction("s-correct", 1, "不对，我说的是 7 月", tmp_path)["signal"] == "corrected"
    p3 = ScriptedProvider([
        {"actions": [{"type": "conditions"}]},
        extraction(parks=["优胜美地"], dates=["2027年6月1日"], duration="4天", origin="弗雷斯诺", preferences=["节奏适中"]),
        {"actions": [{"type": "conditions"}]},
        extraction(dates=["7 月"]),
    ])
    r3 = conversation.run_case(cases["F20261204-correct-2"], p3)
    assert r3["ok"], r3
