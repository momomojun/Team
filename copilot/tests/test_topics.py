"""普通人常问的几件事（topics.py，12-07 hard-v2）：认得出问的是什么、附上的资料对、没问的不加"""
import datetime as dt

from conftest import extraction

from nps_copilot import tools, topics

SUNDAY = dt.date(2026, 10, 18)


def test_unrelated_questions_add_nothing():
    for question in ("雷尼尔山好玩吗", "Bear Lake for sure", "第二天排太满了", "Tioga Road 那时候开吗"):
        assert tools.topic_lines(question, ["yose"], None) == ([], [])


def test_dog_question_is_honest_and_cites_nps():
    lines, asked = tools.topic_lines("约书亚树能带狗吗", [], None)
    assert asked == ["dog"]
    assert "网站还没整理" in lines[0] and "nps.gov/subjects/pets" in lines[0]
    assert "jotr" in lines[1]


def test_cliff_question_uses_the_safety_module():
    lines, asked = tools.topic_lines("听说大峡谷边上很多地方没有栏杆，带5岁的孩子去会不会很危险？", [], None)
    assert "safety" in asked
    assert lines[0].startswith("- 安全 · 坠落")
    assert any("nps.gov/grca/planyourvisit/safety.htm" in line for line in lines)


def test_bear_question_in_english():
    lines, _ = tools.topic_lines("what do we do if we actually see a bear", ["glac"], None)
    assert lines[0].startswith("- Safety · Bears")


def test_named_trail_gets_its_suitability():
    lines, _ = tools.topic_lines("雾径能推轮椅上去吗", ["yose"], None)
    assert lines[0].startswith("- 雾径 · 弗纳尔瀑布（同行适合度）") and "坐轮椅去不了" in lines[0]
    lines, _ = tools.topic_lines("Bright Angel步道能往下走一小段吗？3岁的能走吗？", ["grca"], None)
    assert "光明天使步道" in lines[0]


def test_named_hike_with_a_toddler_in_the_trip():
    lines, asked = tools.topic_lines("my friend said Angels Landing is a must, is it ok if I carry her in a backpack?",
                                     ["zion"], {"party": {"youngestKid": 2}})
    assert asked == ["access"] and "kids 12+" in lines[0]


def test_wheelchair_without_a_park_counts_parks():
    lines, _ = tools.topic_lines("my wife uses a wheelchair. which national park would be easiest for her?", [], None)
    assert "parks with the most such sights" in lines[0]


def test_fee_question_looks_up_fees():
    requests, trace = tools.plan_requests("门票要提前买吗？大概多少钱", ["zion"], None, None, SUNDAY)
    assert requests == [{"tool": "fees", "park": "zion"}] and trace["why"] == "fees"


def test_signal_question_mentions_offline_maps():
    lines, asked = tools.topic_lines("里面手机有信号吗？我怕迷路", ["zion"], None)
    assert asked == ["signal"] and "离线地图" in lines[-1]


def test_short_names_need_enough_letters():
    assert topics.short_name("Bright Angel Trail") == "Bright Angel"
    assert topics.short_name("Rim Trail") == ""


def test_senior_age_and_gear_are_read_by_rule(make_intake):
    intake = make_intake(extraction(party=["坐轮椅"]))
    intake.step("我妈70多了，坐轮椅，想带她去看优胜美地的瀑布，可行吗？")
    assert intake.party.get("seniors") is True and intake.party.get("wheelchair") is True
    intake = make_intake(extraction())
    intake.step("also my dad is 72 and has bad knees, keep it easy")
    assert intake.party.get("seniors") is True
    intake = make_intake(extraction(party=["2 year old"]))
    intake.step("taking my 2 year old to Zion, is it safe? can we use a stroller there?")
    assert intake.party.get("stroller") is True and intake.party.get("youngestKid") == 2
    intake = make_intake(extraction())
    intake.step("the hike is 60 miles, we don't need a stroller")
    assert not intake.party.get("seniors") and not intake.party.get("stroller")
