"""팔 지표: 어깨 최대 거상 각도와 반복(rep) 구분. (담당: 팀원 A)

실시간 사용을 전제로 과거 프레임만 사용한다 (미래 프레임 참조 금지).
"""

from __future__ import annotations

from collections import deque
from typing import Any

import numpy as np

from analysis.common import Side, elevation_angle, is_detected, select_side


class ArmTracker:
    """프레임마다 어깨 거상 각도를 계산하고 반복을 구분한다."""

    def __init__(self, window: int = 5, side: Side | None = None) -> None:
        """
        Args:
            window: 이동 평균 평활화 창 크기 (과거 프레임 수).
            side: 측정할 쪽. None이면 프레임마다 select_side()로 자동 선택.
        """
        self.window = window
        self.side = side
        self._raw: deque[float] = deque(maxlen=window)
        self.elev_raw: float | None = None  # 마지막 프레임의 평활화 전 값 (frames.csv용)

        # TODO(팀원 A): 반복 구분용 상태 변수
        self.rep_no: int | None = None
        self.max_elev: float | None = None
        self.peak_time: float | None = None

    def update(self, kp: np.ndarray | None, t: float) -> dict[str, Any]:
        """한 프레임의 관절점으로 상태를 갱신한다.

        Args:
            kp: 관절점 배열 (17, 3) 또는 None(미검출).
            t: 프레임 시각 (초).

        Returns:
            {"elev": 평활화된 거상 각도 | None,
             "rep_no": 현재 반복 번호 | None,
             "rep_done": 이번 프레임에서 반복 하나가 끝났으면 True,
             "peak_time": 끝난 반복의 최대 거상 시각 | None,
             "max_elev": 끝난 반복의 최대 거상 각도 | None}
        """
        self.elev_raw = None
        elev: float | None = None

        if kp is not None:
            side = self.side or select_side(kp)
            if is_detected(kp, side):
                self.elev_raw = elevation_angle(kp, side)
                self._raw.append(self.elev_raw)
                elev = float(np.mean(self._raw))

        # TODO(팀원 A): 반복 구분 로직
        #   - 정지(팔 내림) → 올림 → 최고점 → 내림 → 정지 를 한 반복으로 본다.
        #   - 시작/종료 임계각(예: 30°)과 히스테리시스를 둬서 떨림에 의한 오검출을 막는다.
        #   - 반복 중 최대 elev와 그 시각을 기록하고, 반복이 끝난 프레임에서
        #     rep_done=True, rep_no, peak_time, max_elev를 반환한다.
        #   - time_to_peak_s 계산을 위해 반복 시작 시각도 저장해 둔다.
        rep_done = False

        return {
            "elev": elev,
            "rep_no": self.rep_no,
            "rep_done": rep_done,
            "peak_time": self.peak_time if rep_done else None,
            "max_elev": self.max_elev if rep_done else None,
        }
