"""몸통 지표: 등 기울기, 기준(정지) 자세, 동작 중 젖혀짐. (담당: 팀원 B)"""

from __future__ import annotations

from collections import deque
from typing import Any

import numpy as np

from analysis.common import Side, is_detected, select_side, trunk_tilt


class TrunkTracker:
    """프레임마다 몸통 기울기를 계산하고 기준값(baseline)을 관리한다."""

    def __init__(
        self,
        baseline_sec: float = 3.0,
        side: Side | None = None,
        history_size: int = 3000,
    ) -> None:
        """
        Args:
            baseline_sec: 시작 후 baseline 계산에 쓰는 시간 (초). 이 동안 정지 자세를 유지한다.
            side: 측정할 쪽. None이면 프레임마다 select_side()로 자동 선택.
            history_size: tilt_at() 조회용으로 보관할 최근 프레임 수.
        """
        self.baseline_sec = baseline_sec
        self.side = side
        self.baseline: float | None = None
        self._t0: float | None = None
        self._baseline_samples: list[float] = []
        self._times: deque[float] = deque(maxlen=history_size)
        self._tilts: deque[float] = deque(maxlen=history_size)

    def update(self, kp: np.ndarray | None, t: float) -> dict[str, Any]:
        """한 프레임의 관절점으로 상태를 갱신한다.

        Args:
            kp: 관절점 배열 (17, 3) 또는 None(미검출).
            t: 프레임 시각 (초).

        Returns:
            {"trunk_tilt": 몸통 기울기 | None,
             "phase": "stand" | "move" | None,
             "baseline": 처음 baseline_sec초 평균 기울기 | None(아직 계산 전)}
        """
        if self._t0 is None:
            self._t0 = t

        tilt: float | None = None
        if kp is not None:
            side = self.side or select_side(kp)
            if is_detected(kp, side, names=("shoulder", "hip")):
                tilt = trunk_tilt(kp, side)
                self._times.append(t)
                self._tilts.append(tilt)

        # 처음 baseline_sec초 동안의 평균을 baseline으로 사용
        if self.baseline is None:
            if t - self._t0 <= self.baseline_sec:
                if tilt is not None:
                    self._baseline_samples.append(tilt)
            elif self._baseline_samples:
                self.baseline = float(np.mean(self._baseline_samples))

        # TODO(팀원 B): 정지/동작 구분
        #   - 예: 최근 N프레임 trunk_tilt(또는 팔 각도) 변화량의 표준편차가 임계값 이하면 "stand".
        #   - baseline 구간에서 사람이 실제로 정지했는지도 이 판정으로 검증한다.
        phase: str | None = None

        return {"trunk_tilt": tilt, "phase": phase, "baseline": self.baseline}

    def tilt_at(self, t: float) -> float | None:
        """시각 t에 가장 가까운 프레임의 몸통 기울기를 돌려준다.

        Args:
            t: 조회할 시각 (초).

        Returns:
            몸통 기울기(도). 기록이 없으면 None.
        """
        if not self._times:
            return None
        idx = int(np.argmin(np.abs(np.asarray(self._times) - t)))
        return self._tilts[idx]
