"""微调数据（copilot/train/make_data.py）：每个片段都是原话里的子串、和评测题像的会被扔掉、同样的 seed 结果一样"""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "train"))

import make_data  # noqa: E402
from nps_copilot.intake import FIELDS  # noqa: E402


def test_every_span_is_copied_from_the_message():
    rng = random.Random(3)
    parks, places, to_hant = make_data.park_names(), make_data.cities(), make_data.hans_to_hant()
    for _ in range(1500):
        message, label = make_data.build(rng, parks, places, to_hant)
        assert set(label) == set(FIELDS)
        for key in ("parks", "dates", "party", "preferences"):
            assert all(span in message for span in label[key]), (message, key)
        for key in ("duration", "origin", "destination"):
            assert label[key] is None or label[key] in message, (message, key)


def test_english_sentences_use_english_city_names():
    rng = random.Random(5)
    parks, places, to_hant = make_data.park_names(), make_data.cities(), make_data.hans_to_hant()
    for _ in range(300):
        message, label = make_data.build(rng, parks, places, to_hant)
        if message.isascii() and label["origin"]:
            assert label["origin"].isascii()


def test_sentences_like_the_evals_are_dropped():
    texts = make_data.eval_texts()
    assert len(texts) > 300
    guard = make_data.LeakGuard(texts)
    assert guard.leaks(texts[0])
    assert guard.leaks("我们英语不好，第一次在美国自驾，从西雅图去雷尼尔山玩一天行吗？")
    assert not guard.leaks("想去皇家岛，五天")


def test_same_seed_same_data(tmp_path):
    for out in (tmp_path / "a", tmp_path / "b"):
        sys.argv = ["make_data.py", "--n", "60", "--seed", "9", "--out", str(out)]
        make_data.main()
    assert (tmp_path / "a" / "train.jsonl").read_bytes() == (tmp_path / "b" / "train.jsonl").read_bytes()
    row = json.loads((tmp_path / "a" / "train.jsonl").read_text(encoding="utf-8").splitlines()[0])
    assert [m["role"] for m in row["messages"]] == ["system", "user", "assistant"]
    assert set(json.loads(row["messages"][2]["content"])) == set(FIELDS)


def test_second_version_covers_the_wordings_v1_missed():
    """第二版数据（12-09）补的说法：繁体整句、中英混说、追问后只回一个片段的短句、带年份的完整日期"""
    rng = random.Random(7)
    parks, places, to_hant = make_data.park_names(), make_data.cities(), make_data.hans_to_hant()
    rows = [make_data.build(rng, parks, places, to_hant) for _ in range(3000)]
    hant = set(to_hant.values()) - set(to_hant)
    assert any(any(ch in hant for ch in message) for message, _ in rows)
    assert any(not message.isascii() and any(c.isascii() and c.isalpha() for c in message) for message, _ in rows)
    assert any(sum(bool(v) for v in label.values()) == 1 and len(message) <= 12 for message, label in rows)
    assert any(any("年" in d for d in label["dates"]) for _, label in rows)
