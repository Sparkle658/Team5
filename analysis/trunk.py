"""Streaming compatibility adapter; stationary median baseline and fixed facing/side."""
from __future__ import annotations

from collections import deque
import math
import numpy as np

from analysis.common import Side, facing_direction, get_point, is_detected, select_side


class TrunkTracker:
    def __init__(self, baseline_sec: float = 3.0, side: Side | None = None, history_size: int = 3000) -> None:
        self.baseline_sec, self.side = baseline_sec, side
        self.baseline = self._t0 = self._facing = None
        self._samples = []
        self._times, self._tilts = deque(maxlen=history_size), deque(maxlen=history_size)
        self._finalized = False

    def update(self, kp, t: float) -> dict:
        if self._t0 is None:
            self._t0 = t
        tilt = None
        if kp is not None:
            if self.side is None:
                self.side = select_side(kp)
            if is_detected(kp, self.side, ("shoulder", "hip"), 0.3):
                if self._facing is None:
                    self._facing = facing_direction(kp, self.side)
                sx, sy, _ = get_point(kp, f"{self.side}_shoulder")
                hx, hy, _ = get_point(kp, f"{self.side}_hip")
                if (sx, sy) != (hx, hy):
                    candidate = math.degrees(math.atan2(sx - hx, hy - sy)) * self._facing
                    if math.isfinite(candidate):
                        tilt = candidate
        self._times.append(t)
        self._tilts.append(tilt)
        if t - self._t0 < self.baseline_sec:
            self._samples.append((t, tilt))
        elif not self._finalized:
            valid = [v for _, v in self._samples if v is not None]
            duration = sum(min(b[0], self._t0 + self.baseline_sec) - a[0] for a, b in zip(self._samples, self._samples[1:] + [(t, tilt)]) if a[1] is not None)
            if valid and duration / self.baseline_sec >= 0.9 and max(valid) - min(valid) <= 5:
                self.baseline = float(np.median(valid))
            self._finalized = True
        phase = "stand" if t - self._t0 < self.baseline_sec else "move"
        return {"trunk_tilt": tilt, "phase": phase, "baseline": self.baseline}

    def tilt_at(self, t: float) -> float | None:
        if not self._times:
            return None
        index = int(np.argmin(np.abs(np.asarray(self._times) - t)))
        return self._tilts[index] if abs(self._times[index] - t) <= 0.1 else None
