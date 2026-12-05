"""检查线上 /stats 或本机日志的 SLO 阈值，供 GitHub Actions 定时告警使用。"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "copilot"))

from nps_copilot import feedback, monitor  # noqa: E402


def fetch_stats(url: str, days: int, token: str | None = None) -> dict:
    headers = {"X-Copilot-Token": token} if token else {}
    req = urllib.request.Request(f"{url.rstrip('/')}/stats?days={days}", headers=headers)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def format_report(slo: dict, source: str, days: int, repo: str = "momomojun/Team") -> str:
    status = slo["status"]
    metrics = slo.get("metrics") or {}
    lines = [
        "<!-- copilot-slo-rolling -->",
        f"### Copilot SLO 自动巡检（最近 {days} 天）/ Copilot SLO Check (last {days}d)",
        "",
        f"- **状态 / Status**: `{status}`（样本轮数 / Turns: `{slo.get('turns', 0)}`，最低门限 `{slo.get('min_turns', 10)}`）",
        f"- **来源 / Source**: `{source}`",
        "",
    ]
    if slo.get("breaches"):
        lines.append("#### 触发告警的指标 / Breached SLOs")
        lines.append("")
        lines.append("| 指标 / Metric | 当前值 / Actual | 红线 / Threshold |")
        lines.append("|---|---:|---:|")
        for item in slo["breaches"]:
            lines.append(f"| {item['label']} (`{item['metric']}`) | `{item['value']}` | `{item['threshold']}` |")
        lines.append("")
        lines.append(
            f"**建议操作**：请前往后台 `/zh-Hans/admin` 核对异常版本，如需回滚可在 "
            f"[Deploy Copilot to Modal](https://github.com/{repo}/actions/workflows/modal-deploy.yml) "
            f"选择上一个稳定 `copilot-v*` tag 一键回滚。"
        )
        lines.append("")
    else:
        lines.append("当前所有 SLO 指标均处于健康阈值内（或样本不足暂未触发告警）。")
        lines.append("")
    lines.append(f"- **当前快照 / Snapshot**: `{json.dumps(metrics, ensure_ascii=False)}`")
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", help="Copilot 服务地址（不传则读本机运行日志）")
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--out", type=Path, help="输出 Markdown 告警报告路径")
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "momomojun/Team"))
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    if args.url:
        payload = fetch_stats(args.url, args.days, os.environ.get("COPILOT_TOKEN"))
        slo = payload.get("slo") or monitor.check_slo([], [])
        source = args.url
    else:
        slo = monitor.check_slo(monitor.load(args.days), feedback.load(args.days))
        source = "local"

    report = format_report(slo, source, args.days, args.repo)
    if args.out:
        args.out.write_text(report, encoding="utf-8")
    else:
        print(report)
    breached = 1 if slo["status"] == "alert" else 0
    print(f"STATUS={slo['status']}")
    print(f"BREACHED={breached}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
