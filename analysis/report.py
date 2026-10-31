"""Download the same PDF/CSV as the app; retain legacy CSV plotting as an explicit mode."""
from __future__ import annotations

import argparse
from pathlib import Path
import urllib.parse
import urllib.request


def plot_history(reps_csv: str | Path, pain_csv: str | Path, mdc: float | None = None) -> None:
    import matplotlib.pyplot as plt
    import pandas as pd

    reps = pd.read_csv(reps_csv)
    pain = pd.read_csv(pain_csv) if Path(pain_csv).exists() else pd.DataFrame()
    columns = [column for column in ("max_elev", "trunk_ext_at_max") if column in reps]
    if not columns or "session_id" not in reps:
        raise ValueError("기존 reps CSV에 session_id/max_elev/trunk_ext_at_max가 필요합니다.")
    summary = reps.groupby("session_id", sort=False)[columns].median()
    figures, axes = plt.subplots(len(columns) + (0 if pain.empty else 1), 1, squeeze=False, figsize=(10, 4 * (len(columns) + (0 if pain.empty else 1))))
    for index, column in enumerate(columns):
        ax = axes[index, 0]
        ax.plot(summary.index.astype(str), summary[column], "o-")
        ax.set_ylabel(f"{column} (deg)")
        # Legacy callers may explicitly supply an experimentally reviewed MDC.
        if mdc is not None and mdc > 0 and not summary[column].dropna().empty:
            baseline = summary[column].dropna().iloc[0]
            ax.axhspan(baseline - mdc, baseline + mdc, alpha=0.12)
    if not pain.empty:
        if "session_id" in pain and "pain_score" in pain:
            axes[-1, 0].plot(pain["session_id"].astype(str), pain["pain_score"], "o-")
            axes[-1, 0].set_ylabel("Self-reported pain (0-10)")
    figures.suptitle("Observed measurements; no causal or clinical-improvement inference")
    figures.tight_layout()
    destination = Path(reps_csv).with_name("history.png")
    figures.savefig(destination)
    plt.close(figures)
    print(destination)


def main() -> None:
    parser = argparse.ArgumentParser(description="앱과 동일한 기록 보고서 다운로드")
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--participant-id", default="P1")
    parser.add_argument("--format", choices=("pdf", "csv"), default="pdf")
    parser.add_argument("--date-from")
    parser.add_argument("--date-to")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--reps", type=Path, help="기존 CSV 그래프 모드")
    parser.add_argument("--pain", type=Path, default=Path("data/pain_log.csv"))
    parser.add_argument("--mdc", type=float, help="직접 검토한 반복측정 MDC만 지정")
    args = parser.parse_args()
    if args.reps:
        plot_history(args.reps, args.pain, args.mdc)
        return
    query = {"participant_id": args.participant_id, "format": args.format}
    if args.date_from:
        query["date_from"] = args.date_from
    if args.date_to:
        query["date_to"] = args.date_to
    destination = args.out or Path("data/reports") / f"report.{args.format}"
    destination.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(args.api.rstrip("/") + "/reports?" + urllib.parse.urlencode(query), timeout=120) as response:
        destination.write_bytes(response.read())
    print(destination)


if __name__ == "__main__":
    main()
