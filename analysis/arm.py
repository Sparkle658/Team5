"""Streaming compatibility adapter; fixed side and causal complete-repetition detection."""
from __future__ import annotations

from collections import deque
import numpy as np

from analysis.common import Side, elevation_angle, is_detected, select_side


class ArmTracker:
    def __init__(self, window: int = 5, side: Side | None = None) -> None:
        self.window, self.side = window, side
        self._raw = deque(maxlen=window)
        self.elev_raw = None
        self.rep_no = 0
        self.max_elev = self.peak_time = None
        self._start = self._missing_start = None
        self._ready = False

    def update(self, kp, t: float) -> dict:
        self.elev_raw = None
        elev = None
        if kp is not None:
            if self.side is None:
                self.side = select_side(kp)
            if is_detected(kp, self.side, thr=0.3):
                raw = elevation_angle(kp, self.side)
                if np.isfinite(raw):
                    self.elev_raw = raw
                    self._raw.append(raw)
                    elev = float(np.mean(self._raw))
        done = False
        start = self._start
        if elev is None:
            self._raw.clear()
            if self._missing_start is None:
                self._missing_start = t
            if t - self._missing_start >= 0.5:
                self._start, self._ready = None, False
        else:
            if self._missing_start is not None and t - self._missing_start >= 0.5:
                self._start, self._ready = None, False
            self._missing_start = None
            if self._start is None:
                if elev <= 20:
                    self._ready = True
                elif elev >= 30 and self._ready:
                    self._start, self.max_elev, self.peak_time, self._ready = t, elev, t, False
            else:
                if elev > self.max_elev:
                    self.max_elev, self.peak_time = elev, t
                if elev <= 20:
                    done = t - self._start >= 0.5
                    if done:
                        self.rep_no += 1
                    start = self._start
                    self._start, self._ready = None, True
        return {"elev": elev, "rep_no": self.rep_no or None, "rep_done": done, "peak_time": self.peak_time if done else None, "max_elev": self.max_elev if done else None, "start_time": start if done else None, "time_to_peak_s": self.peak_time - start if done else None}
