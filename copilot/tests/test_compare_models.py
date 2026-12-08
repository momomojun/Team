"""静态验证 compare-v1 双语对比测试集与 compare_models.py 运行器（不调用真模型）。"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "eval"))


def test_compare_v1_dataset_is_balanced_and_valid():
    cases = [json.loads(line) for line in (ROOT / "eval" / "cases" / "compare-v1.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(cases) == 30
    assert len({c["id"] for c in cases}) == 30
    assert sum(1 for c in cases if c.get("lang") == "zh") == 15
    assert sum(1 for c in cases if c.get("lang") == "en") == 15

    parks = {p["code"] for p in json.loads((ROOT / "contracts" / "parks.json").read_text(encoding="utf-8"))}
    airports = {a["code"] for a in json.loads((ROOT / "contracts" / "airports.json").read_text(encoding="utf-8"))}
    for case in cases:
        for step in case["turns"]:
            req = step.get("expect", {}).get("request") or {}
            for pk in req.get("parks") or []:
                assert pk in parks
            for key in ("origin", "destination"):
                if key in req and "airport" in req[key]:
                    assert req[key]["airport"] in airports


def test_compare_models_parses_defaults_and_renders_table():
    import compare_models

    specs = [spec for _, spec in compare_models.DEFAULT_MODELS]
    assert "gemini:gemini-3.5-flash-lite" in specs
    assert "ollama:qwen3.5:35b-a3b-q4_K_M" in specs
    assert "ollama:qwen4:35b-a3b-q4_K_M" in specs

    table = compare_models.render_markdown([
        {
            "label": "本地 Qwen4", "spec": "ollama:qwen4:35b-a3b-q4_K_M",
            "cases_ok": 27, "cases_total": 30, "zh_ok": 14, "zh_total": 15, "en_ok": 13, "en_total": 15,
            "turns_ok": 52, "turns_total": 56, "calls": 110, "p50_ms": 4200, "p95_ms": 9100,
            "hallucination_catches": 1, "rule_fills": 2, "cost_per_1k_usd": 0.085,
        }
    ])
    assert "本地 Qwen4" in table and "14/15" in table and "13/15" in table
