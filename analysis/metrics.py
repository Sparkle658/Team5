"""Upper-body 2D measurements; thorax-relative values require independent markers."""
from __future__ import annotations

from collections import deque
import math
from typing import Any

import numpy as np

from analysis.common import KEYPOINT_NAMES, angle_between
from analysis.protocols import COMFORT_FLEXION_PROTOCOL, LEGACY_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL

# Retain legacy keys for record readers. New versions separate measurement semantics.
METRICS = ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg",
           "arm_elevation_deg", "elbow_angle_deg", "shoulder_rise_ratio")
DEGREE_METRICS = tuple(name for name in METRICS if name.endswith("_deg"))
REPETITION_REFERENCE = "arm_elevation_deg"
RAISED_METRIC_VERSION = "upper-body-2d-raised-raw-v1"
COMFORT_METRIC_VERSION = "upper-body-2d-comfort-raw-v1"
THORAX_METRICS = (METRICS[0], METRICS[1], METRICS[2], METRICS[5])
VERSIONS = {"model": "rtmpose-l-body7-384-v1", "metric": "upper-body-2d-v2",
            "quality": "pilot-v2", "protocol": "upper-body-side-v2"}
CONFIDENCE_THRESHOLD = 0.3
BASELINE_SECONDS = 3.0
MAX_GAP_SECONDS = 0.5


def _angle_delta(value: float, baseline: float, name: str) -> float:
    difference = value - baseline
    return (difference + 180) % 360 - 180 if name == "head_trunk_angle_deg" else difference


def _median(values: list[float], name: str) -> float:
    if name == "head_trunk_angle_deg":
        center = values[0]
        value = float(np.median([center + _angle_delta(value, center, name) for value in values]))
        return (value + 180) % 360 - 180
    return float(np.median(values))


def _point(kp, side: str, part: str, width: int, height: int):
    if kp is None or np.asarray(kp).shape != (17, 3):
        return None, f"{part}_missing_or_occluded"
    p = np.asarray(kp[KEYPOINT_NAMES.index(f"{side}_{part}")], dtype=float)
    if not np.isfinite(p).all() or p[2] < CONFIDENCE_THRESHOLD:
        return None, f"{part}_missing_or_occluded"
    if not (0 <= p[0] < width and 0 <= p[1] < height):
        return None, f"{part}_outside_frame"
    return p[:2], None


def _reference_axis(reference: dict | None):
    if not reference or reference.get("status") != "available":
        return None
    upper, lower = np.asarray(reference.get("upper"), dtype=float), np.asarray(reference.get("lower"), dtype=float)
    if upper.shape != (2,) or lower.shape != (2,) or not np.isfinite([upper, lower]).all():
        return None
    length = float(np.linalg.norm(upper - lower))
    if length <= 1e-6:
        return None
    return upper, lower, (upper - lower) / length, length


def shoulder_projection(kp, side: str, width: int, height: int, reference: dict | None) -> float | None:
    """Shoulder relative to upper marker, projected on the current marker upward axis."""
    axis = _reference_axis(reference)
    shoulder, _ = _point(kp, side, "shoulder", width, height)
    if axis is None or shoulder is None:
        return None
    return float(np.dot(shoulder - axis[0], axis[2]))


def calculate_metrics(kp: np.ndarray | None, side: str, facing_direction: str, width: int,
                      height: int, thorax_reference: dict | None = None,
                      marker_baseline: dict | None = None) -> tuple[dict[str, float | None], dict[str, list[str]]]:
    """Never substitute a shoulder midpoint or camera vertical for a thorax axis."""
    if side not in ("left", "right") or facing_direction not in ("left", "right"):
        raise ValueError("side and facing_direction must be left or right")
    required = {"arm_trunk_angle_deg": ("shoulder", "elbow"), "trunk_tilt_deg": (),
                "head_trunk_angle_deg": ("ear", "shoulder"),
                "arm_elevation_deg": ("shoulder", "elbow"),
                "elbow_angle_deg": ("shoulder", "elbow", "wrist"), "shoulder_rise_ratio": ("shoulder",)}
    points, failures = {}, {}
    for part in ("shoulder", "elbow", "ear", "wrist"):
        points[part], failures[part] = _point(kp, side, part, width, height)
    values = dict.fromkeys(METRICS)
    reasons: dict[str, list[str]] = {name: [] for name in METRICS}
    axis = _reference_axis(thorax_reference)
    sign = 1 if facing_direction == "right" else -1
    for metric, parts in required.items():
        reasons[metric].extend(failures[part] for part in parts if failures[part])
        if metric in THORAX_METRICS and axis is None:
            reasons[metric].append("thorax_reference_missing")
            if thorax_reference and thorax_reference.get("reason"):
                reasons[metric].append(thorax_reference["reason"])
        if reasons[metric]:
            continue
        shoulder, elbow = points["shoulder"], points["elbow"]
        if metric == "arm_elevation_deg":
            value = angle_between(elbow - shoulder, np.array([0.0, 1.0]))
        elif metric == "elbow_angle_deg":
            value = angle_between(shoulder - elbow, points["wrist"] - elbow)
        elif metric == "arm_trunk_angle_deg":
            value = angle_between(elbow - shoulder, -axis[2])
        elif metric == "trunk_tilt_deg":
            value = math.degrees(math.atan2(axis[2][0], -axis[2][1])) * sign
        elif metric == "head_trunk_angle_deg":
            head = points["ear"] - shoulder
            if np.linalg.norm(head) < 1e-6:
                reasons[metric].append("degenerate_joint_vector")
                continue
            difference = math.atan2(head[0], -head[1]) - math.atan2(axis[2][0], -axis[2][1])
            value = ((math.degrees(difference) + 180) % 360 - 180) * sign
        else:
            if not marker_baseline or not marker_baseline.get("valid"):
                reasons[metric].append("baseline_marker_reference_missing")
                continue
            length = marker_baseline["separation_px"]
            if length is None or not math.isfinite(length) or length <= 0:
                reasons[metric].append("baseline_marker_reference_missing")
                continue
            value = (float(np.dot(shoulder - axis[0], axis[2])) - marker_baseline["shoulder_projection_px"]) / length
        if math.isfinite(value):
            values[metric] = float(value)
        else:
            reasons[metric].append("degenerate_joint_vector")
        for part in parts:
            p = points[part]
            if p[0] < width * 0.03 or p[0] > width * 0.97 or p[1] < height * 0.03 or p[1] > height * 0.97:
                reasons[metric].append(f"{part}_near_frame_edge")
    return values, reasons


class MetricSmoother:
    """Causal five-frame means; missing samples and long PTS gaps reset history."""
    def __init__(self, window: int = 5) -> None:
        self.values = {name: deque(maxlen=window) for name in METRICS}
        self.last_time: float | None = None

    def update(self, raw: dict[str, float | None], time_s: float | None = None) -> dict[str, float | None]:
        if time_s is not None and self.last_time is not None and (time_s <= self.last_time or time_s - self.last_time >= MAX_GAP_SECONDS):
            for history in self.values.values():
                history.clear()
        self.last_time = time_s
        result = {}
        for name, history in self.values.items():
            value = raw.get(name)
            if value is None:
                history.clear()
                result[name] = None
            else:
                history.append(value)
                if name == "head_trunk_angle_deg":
                    radians = np.radians(history)
                    result[name] = math.degrees(math.atan2(float(np.mean(np.sin(radians))), float(np.mean(np.cos(radians)))))
                else:
                    result[name] = float(np.mean(history))
        return result


def _covered_duration(row: dict, end: float | None = None) -> float:
    duration = max(0.0, row["duration_s"])
    if duration >= MAX_GAP_SECONDS:
        return 0.0
    return duration if end is None else max(0.0, min(duration, end - row["time_s"]))


def apply_marker_baseline(rows: list[dict], duration: float) -> dict:
    """Freeze normalization from the initial static interval, never per-frame length."""
    selected = [row for row in rows if row["time_s"] < BASELINE_SECONDS
                and row.get("marker", {}).get("status") == "available"
                and row.get("shoulder_projection_px") is not None]
    coverage = sum(_covered_duration(row, BASELINE_SECONDS) for row in selected) / BASELINE_SECONDS
    lengths = [row["marker"]["separation_px"] for row in selected]
    projections = [row["shoulder_projection_px"] for row in selected]
    tilts = [row["raw"]["trunk_tilt_deg"] for row in selected if row["raw"]["trunk_tilt_deg"] is not None]
    length = float(np.median(lengths)) if lengths else None
    projection = float(np.median(projections)) if projections else None
    still = bool(lengths and tilts) and (max(lengths) - min(lengths) <= length * 0.1
                                         and max(projections) - min(projections) <= length * 0.05
                                         and max(tilts) - min(tilts) <= 5.0)
    valid = duration >= BASELINE_SECONDS and coverage >= 0.90 and still
    baseline = {"valid": valid, "separation_px": length if valid else None,
                "shoulder_projection_px": projection if valid else None,
                "valid_duration_ratio": min(1.0, coverage), "interval_seconds": BASELINE_SECONDS,
                "reason": None if valid else "baseline_marker_reference_missing_or_not_still",
                "normalization": "fixed_initial_marker_separation"}
    for row in rows:
        reasons = row["reasons"]["shoulder_rise_ratio"]
        if valid and row.get("shoulder_projection_px") is not None:
            row["raw"]["shoulder_rise_ratio"] = (row["shoulder_projection_px"] - projection) / length
            row["reasons"]["shoulder_rise_ratio"] = [r for r in reasons if r != "baseline_marker_reference_missing"]
        elif "baseline_marker_reference_missing" not in reasons:
            reasons.append("baseline_marker_reference_missing")
    return baseline


def add_time_series(rows: list[dict]) -> None:
    smoother = MetricSmoother()
    previous = None
    for row in rows:
        row["smooth"] = smoother.update(row["raw"], row["time_s"])
        row["velocity"] = {kind: dict.fromkeys(DEGREE_METRICS) for kind in ("raw", "smooth")}
        row["velocity_reasons"] = {}
        dt = row["time_s"] - previous["time_s"] if previous is not None else None
        for name in DEGREE_METRICS:
            reason = "no_previous_frame" if previous is None else None
            if dt is not None and not (0 < dt < MAX_GAP_SECONDS):
                reason = "timestamp_gap"
            for kind in ("raw", "smooth"):
                value = row[kind].get(name)
                prior = previous[kind].get(name) if previous is not None else None
                if reason is None and value is not None and prior is not None:
                    row["velocity"][kind][name] = _angle_delta(value, prior, name) / dt
                elif reason is None:
                    row["velocity_reasons"][name] = "missing_adjacent_sample"
            if reason:
                row["velocity_reasons"][name] = reason
        previous = row


def missing_intervals(rows: list[dict], name: str) -> list[tuple[float, float]]:
    gaps: list[tuple[float, float]] = []
    start: float | None = None
    end = 0.0
    for row in rows:
        end = row["time_s"] + row["duration_s"]
        missing = row["raw"].get(name) is None or row["duration_s"] >= MAX_GAP_SECONDS
        if missing and start is None:
            start = row["time_s"]
        elif not missing and start is not None:
            gaps.append((start, row["time_s"]))
            start = None
    if start is not None:
        gaps.append((start, end))
    return gaps


def detect_repetitions(rows: list[dict], exclusions: list[dict] | None = None,
                       protocol: str = LEGACY_FLEXION_PROTOCOL) -> list[dict[str, Any]]:
    """Camera-vertical elevation defines repetitions even when markers are lost."""
    if protocol == COMFORT_FLEXION_PROTOCOL:
        duration = rows[-1]["time_s"] + rows[-1]["duration_s"] if rows else 0.0
        return _summarize_comfort(rows, duration)["repetitions"]
    if protocol == RAISED_FLEXION_PROTOCOL:
        return _detect_raised_repetitions(rows, exclusions)
    exclusions = exclusions if exclusions is not None else []
    reps, ready, active, missing_start, last_down = [], False, None, None, None
    previous = None
    for row in rows:
        t, angle = row["time_s"], row["smooth"].get(REPETITION_REFERENCE)
        time_gap = previous is not None and t - previous["time_s"] >= MAX_GAP_SECONDS
        if time_gap:
            if active is not None:
                exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": t, "reason": "timestamp_gap_at_least_0.5_seconds"})
            active, ready, last_down = None, False, None
        previous = row
        if angle is None:
            if missing_start is None:
                missing_start = t
            if t + row["duration_s"] - missing_start >= MAX_GAP_SECONDS:
                if active is not None:
                    exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": t + row["duration_s"], "reason": "tracking_gap_at_least_0.5_seconds"})
                active, ready, last_down = None, False, None
            continue
        missing_start = None
        if t < BASELINE_SECONDS:
            ready = angle <= 20
            continue
        if active is None:
            if angle <= 20:
                ready, last_down = True, row
            elif angle >= 30 and ready:
                start = last_down or row
                active = {"start_time_s": start["time_s"], "start_frame": start["frame"],
                          "activation_time_s": t, "peak_time_s": t, "peak_frame": row["frame"],
                          "peak_arm_angle": angle, "peak_reference": REPETITION_REFERENCE,
                          "repetition_reference": REPETITION_REFERENCE}
                ready = False
        else:
            if angle > active["peak_arm_angle"]:
                active.update(peak_time_s=t, peak_frame=row["frame"], peak_arm_angle=angle)
            if angle <= 20:
                if t - active["start_time_s"] >= 0.5:
                    reps.append({**active, "rep_no": len(reps) + 1, "end_time_s": t, "end_frame": row["frame"],
                                 "global_peak_frame": active["peak_frame"], "global_peak_time_s": active["peak_time_s"],
                                 "time_to_peak_s": active["peak_time_s"] - active["start_time_s"]})
                else:
                    exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": t, "reason": "movement_shorter_than_0.5_seconds"})
                active, ready, last_down = None, True, row
    if active is not None:
        exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": rows[-1]["time_s"] + rows[-1]["duration_s"], "reason": "incomplete_repetition"})
    return reps


def _detect_raised_repetitions(rows: list[dict], exclusions: list[dict] | None) -> list[dict[str, Any]]:
    """Raised -> lowered -> raised cycles, relative to the observed initial height.

    The 90-degree instruction is not a diagnostic or counting threshold. A return
    within five degrees of a valid initial hold completes a cycle. The low endpoint
    remains <=20 degrees for at least two consecutive observed samples. A return
    also needs a preceding ascending/held sample within ten degrees of the return
    band; no extra hold after the final endpoint is required. These engineering
    thresholds need validation with real videos; voice cue counts are never used.
    """
    exclusions = exclusions if exclusions is not None else []
    duration = rows[-1]["time_s"] + rows[-1]["duration_s"] if rows else 0.0
    initial, valid = _baseline(rows, REPETITION_REFERENCE, duration)
    if not valid or initial is None or initial < 30:
        exclusions.append({"start_time_s": 0.0, "end_time_s": min(duration, BASELINE_SECONDS),
                           "reason": "raised_baseline_missing_or_not_still"})
        return []
    high = max(30.0, initial - 5.0)
    reps: list[dict[str, Any]] = []
    active, raised, completed = None, None, None
    missing_start, previous = None, None

    def invalidate(reason: str, end: float) -> None:
        nonlocal active, raised, completed
        if active is not None:
            exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": end, "reason": reason})
        active, raised, completed = None, None, None

    for row in rows:
        # Endpoint crossings use observed angles: a causal smoother lags the last
        # ascent and would otherwise require extra unrequested holding frames.
        t, angle = row["time_s"], row["raw"].get(REPETITION_REFERENCE)
        prior = previous
        if previous is not None and t - previous["time_s"] >= MAX_GAP_SECONDS:
            invalidate("timestamp_gap_at_least_0.5_seconds", t)
        previous = row
        if angle is None:
            if active is not None:
                active["low_samples"] = 0
            if missing_start is None:
                missing_start = t
            if t + row["duration_s"] - missing_start >= MAX_GAP_SECONDS:
                invalidate("tracking_gap_at_least_0.5_seconds", t + row["duration_s"])
            continue
        missing_start = None
        # No movement before the full, recorded three-second hold can be a rep.
        if t < BASELINE_SECONDS:
            if angle >= high:
                raised = row
            continue
        if active is None:
            if angle >= high:
                raised = row
                # A completed return can continue rising after entering the band.
                # Extend its endpoint to the observed peak, including the final ascent.
                if completed is not None and angle > completed["peak_arm_angle"]:
                    completed.update(peak_time_s=t, peak_frame=row["frame"], peak_arm_angle=angle,
                                     global_peak_frame=row["frame"], global_peak_time_s=t,
                                     end_time_s=t, end_frame=row["frame"],
                                     time_to_peak_s=t - completed["start_time_s"])
            elif raised is not None and angle < high - 5:
                active = {"start_time_s": max(BASELINE_SECONDS, raised["time_s"]),
                          "start_frame": raised["frame"] if raised["time_s"] >= BASELINE_SECONDS else row["frame"],
                          "activation_time_s": t, "trough_time_s": t, "trough_frame": row["frame"],
                          "trough_arm_angle": angle, "lowered": False, "low_samples": int(angle <= 20),
                          "peak_reference": REPETITION_REFERENCE, "repetition_reference": REPETITION_REFERENCE,
                          "cycle_order": "raised_lowered_raised", "return_threshold_deg": high}
                raised, completed = None, None
            continue
        if angle < active["trough_arm_angle"]:
            active.update(trough_time_s=t, trough_frame=row["frame"], trough_arm_angle=angle)
        active["low_samples"] = active["low_samples"] + 1 if angle <= 20 else 0
        active["lowered"] = active["lowered"] or active["low_samples"] >= 2
        if angle >= high:
            prior_angle = prior["raw"].get(REPETITION_REFERENCE) if prior is not None else None
            supported_return = (prior_angle is not None and prior_angle >= high - 10
                                and angle >= prior_angle - 2)
            if active["lowered"] and not supported_return:
                continue
            if active["lowered"] and t - active["start_time_s"] >= 0.5:
                completed = {**active, "rep_no": len(reps) + 1, "end_time_s": t, "end_frame": row["frame"],
                             "peak_time_s": t, "peak_frame": row["frame"], "peak_arm_angle": angle,
                             "global_peak_frame": row["frame"], "global_peak_time_s": t,
                             "time_to_peak_s": t - active["start_time_s"]}
                completed.pop("lowered")
                completed.pop("low_samples")
                reps.append(completed)
            else:
                exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": t,
                                   "reason": "lowered_position_not_reached" if not active["lowered"] else "movement_shorter_than_0.5_seconds"})
            active, raised = None, row
    if active is not None:
        exclusions.append({"start_time_s": active["start_time_s"], "end_time_s": duration,
                           "reason": "incomplete_repetition"})
    return reps


def _baseline(rows: list[dict], name: str, duration: float):
    selected = [r for r in rows if r["time_s"] < BASELINE_SECONDS and r["raw"].get(name) is not None]
    values = [r["raw"][name] for r in selected]
    unwrapped = [values[0] + _angle_delta(value, values[0], name) for value in values] if values else []
    coverage = sum(_covered_duration(r, BASELINE_SECONDS) for r in selected) / BASELINE_SECONDS
    stationary_range = 0.05 if name == "shoulder_rise_ratio" else 5.0
    valid = duration >= BASELINE_SECONDS and coverage >= 0.90 and bool(values) and max(unwrapped) - min(unwrapped) <= stationary_range
    return _median(values, name) if valid else None, valid


def _phase_dynamics(rows: list[dict], start: float, end: float, band: tuple[float, float] | None = None,
                    series: str = "smooth") -> dict:
    selected = [row for row in rows if start <= row["time_s"] <= end]
    result = {"duration_s": None, "mean_velocity_deg_s": None, "mean_speed_deg_s": None,
              "observed_span_s": max(0.0, end - start), "valid": False, "reason": None,
              "range_fully_traversed": None if band is None else False}
    if len(selected) < 2:
        result["reason"] = "insufficient_phase_samples"
        return result
    if any(row[series].get(REPETITION_REFERENCE) is None for row in selected):
        result["reason"] = "missing_phase_samples"
        return result
    if any(b["time_s"] - a["time_s"] >= MAX_GAP_SECONDS for a, b in zip(selected, selected[1:])):
        result["reason"] = "timestamp_gap"
        return result
    elapsed = change = absolute_change = 0.0
    for a, b in zip(selected, selected[1:]):
        av, bv = a[series][REPETITION_REFERENCE], b[series][REPETITION_REFERENCE]
        dt = b["time_s"] - a["time_s"]
        fraction = 1.0
        if band is not None:
            if abs(bv - av) < 1e-9:
                fraction = 1.0 if band[0] <= av < band[1] else 0.0
            else:
                lo, hi = sorted(((band[0] - av) / (bv - av), (band[1] - av) / (bv - av)))
                fraction = max(0.0, min(1.0, hi) - max(0.0, lo))
        elapsed += dt * fraction
        change += (bv - av) * fraction
        absolute_change += abs(bv - av) * fraction
    if elapsed <= 0:
        result["reason"] = "angle_band_not_reached" if band else "insufficient_phase_duration"
        return result
    if band is not None:
        values = [r[series][REPETITION_REFERENCE] for r in selected]
        result["range_fully_traversed"] = min(values) <= band[0] and max(values) >= band[1]
    result.update(duration_s=elapsed, mean_velocity_deg_s=change / elapsed,
                  mean_speed_deg_s=absolute_change / elapsed, valid=True)
    return result


def _supported_rows(rows: list[dict], metric: str) -> list[dict]:
    """Observations with an adjacent valid sample; never bridge missing frames."""
    supported = set()
    for prior, current in zip(rows, rows[1:]):
        if (prior["raw"].get(metric) is not None and current["raw"].get(metric) is not None
                and 0 < current["time_s"] - prior["time_s"] < MAX_GAP_SECONDS):
            supported.update((prior["frame"], current["frame"]))
    return [row for row in rows if row["frame"] in supported]


def _comfort_attempts(rows: list[dict]) -> list[dict]:
    """Observed excursions with no absolute minimum/maximum arm angle.

    A three-degree reversal band separates motion from small landmark jitter;
    it is an unvalidated engineering segmentation rule, not a ROM requirement.
    Smaller/uncountable movements still remain in observed_motion and frames.csv.
    Every missing sample splits the trajectory instead of inventing movement.
    """
    hysteresis = 3.0
    attempts = []
    anchor = prior = active = last_valid = None

    def finish(end: dict, status: str, reason: str | None) -> None:
        nonlocal active
        if active is None:
            return
        start, peak = active["start"], active["peak"]
        attempts.append({
            "attempt_no": len(attempts) + 1, "status": status, "reason": reason,
            "start_time_s": start["time_s"], "start_frame": start["frame"],
            "end_time_s": end["time_s"], "end_frame": end["frame"],
            "peak_time_s": peak["time_s"], "peak_frame": peak["frame"],
            "peak_angle_deg": peak["raw"][REPETITION_REFERENCE],
            "excursion_deg": peak["raw"][REPETITION_REFERENCE] - start["raw"][REPETITION_REFERENCE],
            "ascent": _phase_dynamics(rows, start["time_s"], peak["time_s"], series="raw"),
            "descent": _phase_dynamics(rows, peak["time_s"], end["time_s"], series="raw"),
        })
        active = None

    for row in rows:
        angle = row["raw"].get(REPETITION_REFERENCE)
        gap = prior is not None and row["time_s"] - prior["time_s"] >= MAX_GAP_SECONDS
        if angle is None or gap:
            if last_valid is not None:
                finish(last_valid, "partial", "tracking_gap")
            anchor = prior = last_valid = None
            if angle is None:
                continue
        if anchor is None:
            anchor = row
        if active is None:
            if angle <= anchor["raw"][REPETITION_REFERENCE]:
                anchor = row
            elif (angle - anchor["raw"][REPETITION_REFERENCE] >= hysteresis and prior is not None
                  and prior["raw"][REPETITION_REFERENCE] - anchor["raw"][REPETITION_REFERENCE] >= hysteresis / 2):
                active = {"start": anchor, "peak": row, "low": row, "lowering": False}
        else:
            peak_angle = active["peak"]["raw"][REPETITION_REFERENCE]
            if angle > peak_angle:
                active["peak"] = row
                peak_angle = angle
            prior_angle = prior["raw"][REPETITION_REFERENCE] if prior is not None else angle
            if not active["lowering"]:
                if peak_angle - angle >= hysteresis and peak_angle - prior_angle >= hysteresis / 2:
                    active["lowering"] = True
                    active["low"] = row
            if active["lowering"]:
                if angle < active["low"]["raw"][REPETITION_REFERENCE]:
                    active["low"] = row
                start_angle = active["start"]["raw"][REPETITION_REFERENCE]
                tolerance = max(1.5, min(5.0, (peak_angle - start_angle) * .15))
                supported_return = prior_angle <= start_angle + tolerance + hysteresis and angle <= prior_angle
                if angle <= start_angle + tolerance and supported_return:
                    finish(row, "completed", None)
                    anchor = row
                elif (angle - active["low"]["raw"][REPETITION_REFERENCE] >= hysteresis
                      and prior_angle - active["low"]["raw"][REPETITION_REFERENCE] >= hysteresis / 2):
                    # Another rise before returning is retained as a partial
                    # attempt, not silently dropped from the report.
                    low = active["low"]
                    finish(low, "partial", "return_not_observed")
                    anchor = low
                    active = {"start": low, "peak": row, "low": row, "lowering": False}
        prior = last_valid = row
    if last_valid is not None:
        finish(last_valid, "partial", "recording_ended_before_return")
    return attempts


def _summarize_comfort(rows: list[dict], duration: float) -> dict:
    """Keep the observed range even when no complete repetition is possible.

    The first three seconds are a requested relaxed reference, not an admission
    gate. Partial attempts and early stops remain measurable without it. Only
    the patient can explain why motion stopped; the algorithm never labels pain.
    """
    attempts = _comfort_attempts(rows)
    completed = [item for item in attempts if item["status"] == "completed"]
    supported = _supported_rows(rows, REPETITION_REFERENCE)
    peak = max(supported, key=lambda row: row["raw"][REPETITION_REFERENCE]) if supported else None
    minimum = min((row["raw"][REPETITION_REFERENCE] for row in supported), default=None)
    maximum = peak["raw"][REPETITION_REFERENCE] if peak else None
    _, arm_baseline_valid = _baseline(rows, REPETITION_REFERENCE, duration)
    coverage = min(1.0, sum(_covered_duration(row) for row in rows
                           if row["raw"].get(REPETITION_REFERENCE) is not None) / duration) if duration > 0 else 0.0
    observed_reasons = []
    if peak is None:
        observed_reasons.append("insufficient_observed_samples")
    if not arm_baseline_valid:
        observed_reasons.append("baseline_missing_or_not_still")
    if coverage < .9:
        observed_reasons.append("limited_valid_duration")
    if any(item["status"] == "partial" for item in attempts):
        observed_reasons.append("partial_motion_retained")
    observed_status = "unavailable" if peak is None else ("caution" if observed_reasons else "available")
    relative_rows = _supported_rows(rows, "arm_trunk_angle_deg")
    relative_peak = max(relative_rows, key=lambda row: row["raw"]["arm_trunk_angle_deg"]) if relative_rows else None
    metrics = {}
    reps = []
    for item in completed:
        reps.append({"rep_no": len(reps) + 1, "start_time_s": item["start_time_s"], "end_time_s": item["end_time_s"],
                     "start_frame": item["start_frame"], "end_frame": item["end_frame"],
                     "peak_time_s": item["peak_time_s"], "peak_frame": item["peak_frame"],
                     "peak_arm_angle": item["peak_angle_deg"], "global_peak_time_s": item["peak_time_s"],
                     "global_peak_frame": item["peak_frame"], "time_to_peak_s": item["peak_time_s"] - item["start_time_s"],
                     "repetition_reference": REPETITION_REFERENCE, "metrics": {}})
    by_frame = {row["frame"]: row for row in rows}
    for name in METRICS:
        samples = _supported_rows(rows, name)
        usable_frames = {row["frame"] for row in samples}
        sample = relative_peak if name in THORAX_METRICS else peak
        value = sample["raw"].get(name) if sample is not None and sample["frame"] in usable_frames else None
        baseline, baseline_valid = _baseline(rows, name, duration)
        gaps = missing_intervals(rows, name)
        ratio = min(1.0, sum(_covered_duration(row) for row in rows if row["raw"].get(name) is not None) / duration) if duration > 0 else 0.0
        reasons = sorted({reason for row in rows for reason in row["reasons"].get(name, [])})
        if value is None:
            reasons.append("insufficient_observed_samples")
        if not baseline_valid:
            reasons.append("baseline_missing_or_not_still")
        if ratio < .9:
            reasons.append("limited_valid_duration")
        if len(completed) < len(attempts):
            reasons.append("partial_motion_retained")
        valid_reps = 0
        for rep in reps:
            sample_row = by_frame[rep["global_peak_frame"]]
            if name in THORAX_METRICS:
                candidates = [row for row in relative_rows if rep["start_time_s"] <= row["time_s"] <= rep["end_time_s"]]
                sample_row = max(candidates, key=lambda row: row["raw"]["arm_trunk_angle_deg"]) if candidates else None
            rep_value = sample_row["raw"].get(name) if sample_row is not None and sample_row["frame"] in usable_frames else None
            valid_reps += rep_value is not None
            rep["metrics"][name] = {"value": rep_value, "baseline": baseline,
                "change": _angle_delta(rep_value, baseline, name) if rep_value is not None and baseline is not None else None,
                "valid": rep_value is not None, "reason": None if rep_value is not None else "missing_at_peak",
                "sample_frame": sample_row["frame"] if sample_row else None,
                "sample_time_s": sample_row["time_s"] if sample_row else None,
                "sample_reference": "arm_trunk_angle_deg" if name in THORAX_METRICS else REPETITION_REFERENCE}
        metrics[name] = {
            "value": value, "baseline": baseline,
            "change": _angle_delta(value, baseline, name) if value is not None and baseline is not None else None,
            "unit": "ratio" if name == "shoulder_rise_ratio" else "deg",
            "reference": "thorax_surface_marker_axis" if name in THORAX_METRICS else ("camera_vertical" if name == REPETITION_REFERENCE else "upperarm_forearm"),
            "quality": {"status": "unavailable" if value is None else ("caution" if reasons else "available"),
                        "valid_duration_ratio": ratio, "valid_rep_count": valid_reps,
                        "longest_missing_seconds": max((end - start for start, end in gaps), default=0.0),
                        "reasons": sorted(set(reasons)), "baseline_valid": baseline_valid, "validation_status": "unvalidated"},
        }
    dynamics = []
    for item in completed:
        value = {"rep_no": len(dynamics) + 1, "ascent": item["ascent"], "descent": item["descent"]}
        for phase, begin, end in (("ascent", item["start_time_s"], item["peak_time_s"]),
                                  ("descent", item["peak_time_s"], item["end_time_s"])):
            for lower, upper in ((0, 60), (60, 120)):
                value[f"{phase}_{lower}_{upper}"] = _phase_dynamics(rows, begin, end, (lower, upper), series="raw")
        dynamics.append(value)
    return {
        "metrics": metrics, "repetitions": reps, "attempts": attempts, "repetition_exclusions": [],
        "repetition_reference": REPETITION_REFERENCE, "metric_series": "raw", "repetition_series": "raw",
        "summary_method": "observed_maximum_including_partial_motion",
        "observed_motion": {"max_angle_deg": maximum, "max_time_s": peak["time_s"] if peak else None,
                            "min_angle_deg": minimum, "excursion_deg": maximum - minimum if maximum is not None else None,
                            "tracked_ratio": coverage, "status": observed_status, "reasons": observed_reasons,
                            "reference": "camera_vertical", "scope": "entire_recording",
                            "completed_count": len(completed), "partial_count": len(attempts) - len(completed)},
        "global_peak": {"frame": peak["frame"], "time_s": peak["time_s"], "value": maximum, "unit": "deg",
                        "reference": REPETITION_REFERENCE,
                        "in_completed_repetition": any(rep["start_time_s"] <= peak["time_s"] <= rep["end_time_s"] for rep in reps)} if peak else None,
        "dynamics": {"reference": REPETITION_REFERENCE, "series": "raw", "velocity_unit": "deg/s", "time_unit": "s",
                     "repetitions": dynamics, "cycle_order": "rest_raised_rest", "interpretation": "observed_timing_not_pain_or_impingement_diagnosis"},
        "baseline_reference": {"pose": "comfortable_rest", "start_time_s": 0.0, "duration_s": BASELINE_SECONDS,
                               "required_for_observed_range": False, "change_interpretation": "difference_from_initial_comfortable_rest_if_still"},
        "repetition_criteria": {"minimum_excursion_deg": 3, "absolute_minimum_angle_deg": None, "maximum_angle_deg": None,
                                "return_tolerance_fraction": .15, "return_tolerance_limits_deg": [1.5, 5],
                                "partial_motion_retained": True, "validation_status": "unvalidated"},
        "versions": {**VERSIONS, "protocol": COMFORT_FLEXION_PROTOCOL, "metric": COMFORT_METRIC_VERSION},
    }


def summarize(rows: list[dict], duration: float, protocol: str = LEGACY_FLEXION_PROTOCOL) -> dict:
    if protocol == COMFORT_FLEXION_PROTOCOL:
        return _summarize_comfort(rows, duration)
    # Use the same temporal series for cycle boundaries, peak samples and phase
    # dynamics. A causal smooth series cannot share raw endpoints without bias.
    series = "raw" if protocol == RAISED_FLEXION_PROTOCOL else "smooth"
    exclusions: list[dict] = []
    reps = detect_repetitions(rows, exclusions, protocol=protocol)
    movement_rows = [row for row in rows if row["time_s"] >= BASELINE_SECONDS and row[series].get(REPETITION_REFERENCE) is not None]
    range_not_reached = bool(movement_rows) and max(row[series][REPETITION_REFERENCE] for row in movement_rows) < 30
    by_frame = {row["frame"]: row for row in rows}
    gap_map = {name: missing_intervals(rows, name) for name in METRICS}
    for rep in reps:
        candidates = [row for row in rows if rep.get("trough_time_s", rep["start_time_s"]) <= row["time_s"] <= rep["end_time_s"]
                      and row[series].get("arm_trunk_angle_deg") is not None]
        long_gap = any(end - start >= MAX_GAP_SECONDS and start < rep["end_time_s"] and end > rep["start_time_s"]
                       for start, end in gap_map["arm_trunk_angle_deg"])
        relative = max(candidates, key=lambda row: row[series]["arm_trunk_angle_deg"]) if candidates and not long_gap else None
        rep.update(relative_peak_frame=relative["frame"] if relative else None,
                   relative_peak_time_s=relative["time_s"] if relative else None,
                   relative_peak_reason=None if relative else ("thorax_tracking_gap_in_repetition" if long_gap else "thorax_reference_missing"))
    metrics = {}
    for name in METRICS:
        gaps = gap_map[name]
        coverage = min(1.0, sum(_covered_duration(row) for row in rows if row["raw"].get(name) is not None) / duration) if duration > 0 else 0.0
        baseline, baseline_valid = _baseline(rows, name, duration)
        reasons = sorted({reason for row in rows for reason in row["reasons"].get(name, [])})
        if range_not_reached:
            reasons.append("repetition_range_not_reached")
        reasons.extend(exclusion["reason"] for exclusion in exclusions)
        if not baseline_valid:
            reasons.append("baseline_missing_or_not_still")
        peak_values, changes = [], []
        for rep in reps:
            index = rep["relative_peak_frame"] if name in THORAX_METRICS else rep["global_peak_frame"]
            peak = by_frame.get(index)
            peak_time = peak["time_s"] if peak else None
            near_gap = peak_time is not None and any(end - start >= MAX_GAP_SECONDS and start <= peak_time + 0.5 and end >= peak_time - 0.5
                                                     for start, end in gaps + gap_map[REPETITION_REFERENCE])
            value = peak[series].get(name) if peak else None
            valid = value is not None and not near_gap
            failure = "missing_near_peak" if near_gap else (rep["relative_peak_reason"] if peak is None and name in THORAX_METRICS else "missing_at_peak")
            change = _angle_delta(value, baseline, name) if valid and baseline is not None else None
            rep.setdefault("metrics", {})[name] = {"value": value if valid else None, "baseline": baseline,
                "change": change, "valid": valid, "reason": None if valid else failure,
                "sample_frame": index, "sample_time_s": peak_time,
                "sample_reference": "arm_trunk_angle_deg" if name in THORAX_METRICS else REPETITION_REFERENCE}
            if valid:
                peak_values.append(value)
                if change is not None:
                    changes.append(change)
            elif failure:
                reasons.append(failure)
        if coverage < 0.7 or not peak_values:
            status = "unavailable"
            reasons.append("insufficient_valid_duration" if coverage < 0.7 else "no_valid_repetitions")
        elif coverage < 0.9 or len(peak_values) < 3:
            status = "caution"
            reasons.append("limited_valid_duration" if coverage < 0.9 else "fewer_than_three_repetitions")
        else:
            status = "available"
        value = _median(peak_values, name) if peak_values and status != "unavailable" else None
        metrics[name] = {"value": value, "baseline": baseline,
                         "change": float(np.median(changes)) if changes and value is not None else None,
                         "unit": "ratio" if name == "shoulder_rise_ratio" else "deg",
                         "reference": "thorax_surface_marker_axis" if name in THORAX_METRICS else ("camera_vertical" if name == REPETITION_REFERENCE else "upperarm_forearm"),
                         "quality": {"status": status, "valid_duration_ratio": coverage, "valid_rep_count": len(peak_values),
                                     "longest_missing_seconds": max((end - start for start, end in gaps), default=0.0),
                                     "reasons": sorted(set(reasons)), "baseline_valid": baseline_valid, "validation_status": "unvalidated"}}
    global_peak = max(movement_rows, key=lambda row: row[series][REPETITION_REFERENCE]) if movement_rows else None
    dynamics = []
    for rep in reps:
        start, peak, end = rep["start_time_s"], rep["global_peak_time_s"], rep["end_time_s"]
        phases = (("ascent", rep["trough_time_s"], end), ("descent", start, rep["trough_time_s"])) if protocol == RAISED_FLEXION_PROTOCOL else (("ascent", start, peak), ("descent", peak, end))
        item = {"rep_no": rep["rep_no"]}
        for phase, begin, finish in phases:
            item[phase] = _phase_dynamics(rows, begin, finish, series=series)
            for lower, upper in ((0, 60), (60, 120)):
                item[f"{phase}_{lower}_{upper}"] = _phase_dynamics(rows, begin, finish, (lower, upper), series=series)
        dynamics.append(item)
    result = {"metrics": metrics, "repetitions": reps, "repetition_exclusions": exclusions,
            "repetition_reference": REPETITION_REFERENCE,
            "global_peak": {"frame": global_peak["frame"], "time_s": global_peak["time_s"],
                            "value": global_peak[series][REPETITION_REFERENCE], "unit": "deg",
                            "reference": REPETITION_REFERENCE,
                            "in_completed_repetition": any(rep["start_frame"] <= global_peak["frame"] <= rep["end_frame"] for rep in reps)} if global_peak else None,
            "dynamics": {"reference": REPETITION_REFERENCE, "series": series, "velocity_unit": "deg/s",
                         "time_unit": "s", "repetitions": dynamics, "interpretation": "observed_timing_not_pain_or_impingement_diagnosis"},
            "versions": dict(VERSIONS)}
    result["versions"]["protocol"] = protocol
    if protocol == RAISED_FLEXION_PROTOCOL:
        result["versions"]["metric"] = RAISED_METRIC_VERSION
        result["metric_series"] = "raw"
        result["baseline_reference"] = {"pose": "raised_arm", "start_time_s": 0.0, "duration_s": BASELINE_SECONDS,
                                        "change_interpretation": "difference_from_initial_raised_pose_not_neutral_pose"}
        result["dynamics"]["cycle_order"] = "raised_lowered_raised"
        result["repetition_series"] = "raw"
        result["repetition_criteria"] = {"lowered_max_deg": 20, "lowered_min_consecutive_samples": 2,
                                          "return_tolerance_deg": 5, "preceding_return_band_deg": 10,
                                          "validation_status": "unvalidated"}
    return result
