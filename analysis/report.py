"""측정 이력 시각화. (담당: 팀원 A)

사용 예: python -m analysis.report --reps data/reps.csv --pain data/pain_log.csv --mdc 5.0
"""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd


def plot_history(reps_csv: str | Path, pain_csv: str | Path, mdc: float) -> None:
    """세션별 최대 거상 각도·몸통 젖혀짐과 통증 점수 변화를 그린다.

    Args:
        reps_csv: reps.csv 경로.
        pain_csv: pain_log.csv 경로.
        mdc: 최소 탐지 변화량(도). 이보다 작은 변화는 측정 오차 범위로 표시한다.
    """
    reps = pd.read_csv(reps_csv) if Path(reps_csv).exists() else pd.DataFrame()
    pain = pd.read_csv(pain_csv) if Path(pain_csv).exists() else pd.DataFrame()
    print(f"reps: {len(reps)}행, pain_log: {len(pain)}행, MDC={mdc}°")

    # TODO(팀원 A):
    #   - reps.csv의 session_id를 sessions.csv와 합쳐 날짜별로 정렬
    #   - 세션별 max_elev 평균(±표준편차) 꺾은선 그래프, 첫 세션 기준 ±MDC 띠 표시
    #   - trunk_ext_at_max를 같은 x축의 보조 그래프로 표시
    #   - pain_log.csv의 pain_score를 날짜별로 겹쳐 그리기 (보조 y축)
    #   - matplotlib으로 그린 뒤 docs/ 또는 data/ 아래에 PNG로 저장
    print("TODO: plot_history는 아직 구현되지 않았습니다.")


def main() -> None:
    parser = argparse.ArgumentParser(description="측정 이력 그래프")
    parser.add_argument("--reps", default="data/reps.csv")
    parser.add_argument("--pain", default="data/pain_log.csv")
    parser.add_argument("--mdc", type=float, default=0.0)
    args = parser.parse_args()
    plot_history(args.reps, args.pain, args.mdc)


if __name__ == "__main__":
    main()
