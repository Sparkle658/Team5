"""Upper-body 2D measurements; thorax-relative values require independent markers."""
from __future__ import annotations

from collections import deque
import math
from typing import Any

import numpy as np

from analysis.common import KEYPOINT_NAMES, angle_between

# Retain legacy keys for record readers. New versions separate measurement semantics.
METRICS = ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg",
           "arm_elevation_deg", "elbow_angle_deg", "shoulder_rise_ratio")
DEGREE_METRICS = tuple(name for name in METRICS if name.endswith("_deg"))
REPETITION_REFERENCE = "arm_elevation_deg"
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


def detect_repetitions(rows: list[dict], exclusions: list[dict] | None = None) -> list[dict[str, Any]]:
    """Camera-vertical elevation defines repetitions even when markers are lost."""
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


def _baseline(rows: list[dict], name: str, duration: float):
    selected = [r for r in rows if r["time_s"] < BASELINE_SECONDS and r["raw"].get(name) is not None]
    values = [r["raw"][name] for r in selected]
    unwrapped = [values[0] + _angle_delta(value, values[0], name) for value in values] if values else []
    coverage = sum(_covered_duration(r, BASELINE_SECONDS) for r in selected) / BASELINE_SECONDS
    stationary_range = 0.05 if name == "shoulder_rise_ratio" else 5.0
    valid = duration >= BASELINE_SECONDS and coverage >= 0.90 and bool(values) and max(unwrapped) - min(unwrapped) <= stationary_range
    return _median(values, name) if valid else None, valid


def _phase_dynamics(rows: list[dict], start: float, end: float, band: tuple[float, float] | None = None) -> dict:
    selected = [row for row in rows if start <= row["time_s"] <= end]
    result = {"duration_s": None, "mean_velocity_deg_s": None, "mean_speed_deg_s": None,
              "observed_span_s": max(0.0, end - start), "valid": False, "reason": None,
              "range_fully_traversed": None if band is None else False}
    if len(selected) < 2:
        result["reason"] = "insufficient_phase_samples"
        return result
    if any(row["smooth"].get(REPETITION_REFERENCE) is None for row in selected):
        result["reason"] = "missing_phase_samples"
        return result
    if any(b["time_s"] - a["time_s"] >= MAX_GAP_SECONDS for a, b in zip(selected, selected[1:])):
        result["reason"] = "timestamp_gap"
        return result
    elapsed = change = absolute_change = 0.0
    for a, b in zip(selected, selected[1:]):
        av, bv = a["smooth"][REPETITION_REFERENCE], b["smooth"][REPETITION_REFERENCE]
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
        values = [r["smooth"][REPETITION_REFERENCE] for r in selected]
        result["range_fully_traversed"] = min(values) <= band[0] and max(values) >= band[1]
    result.update(duration_s=elapsed, mean_velocity_deg_s=change / elapsed,
                  mean_speed_deg_s=absolute_change / elapsed, valid=True)
    return result


def summarize(rows: list[dict], duration: float) -> dict:
    exclusions: list[dict] = []
    reps = detect_repetitions(rows, exclusions)
    movement_rows = [row for row in rows if row["time_s"] >= BASELINE_SECONDS and row["smooth"].get(REPETITION_REFERENCE) is not None]
    range_not_reached = bool(movement_rows) and max(row["smooth"][REPETITION_REFERENCE] for row in movement_rows) < 30
    by_frame = {row["frame"]: row for row in rows}
    gap_map = {name: missing_intervals(rows, name) for name in METRICS}
    for rep in reps:
        candidates = [row for row in rows if rep["start_time_s"] <= row["time_s"] <= rep["end_time_s"]
                      and row["smooth"].get("arm_trunk_angle_deg") is not None]
        long_gap = any(end - start >= MAX_GAP_SECONDS and start < rep["end_time_s"] and end > rep["start_time_s"]
                       for start, end in gap_map["arm_trunk_angle_deg"])
        relative = max(candidates, key=lambda row: row["smooth"]["arm_trunk_angle_deg"]) if candidates and not long_gap else None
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
            value = peak["smooth"].get(name) if peak else None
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
    global_peak = max(movement_rows, key=lambda row: row["smooth"][REPETITION_REFERENCE]) if movement_rows else None
    dynamics = []
    for rep in reps:
        start, peak, end = rep["start_time_s"], rep["global_peak_time_s"], rep["end_time_s"]
        item = {"rep_no": rep["rep_no"], "ascent": _phase_dynamics(rows, start, peak), "descent": _phase_dynamics(rows, peak, end)}
        for phase, begin, finish in (("ascent", start, peak), ("descent", peak, end)):
            for lower, upper in ((0, 60), (60, 120)):
                item[f"{phase}_{lower}_{upper}"] = _phase_dynamics(rows, begin, finish, (lower, upper))
        dynamics.append(item)
    return {"metrics": metrics, "repetitions": reps, "repetition_exclusions": exclusions,
            "repetition_reference": REPETITION_REFERENCE,
            "global_peak": {"frame": global_peak["frame"], "time_s": global_peak["time_s"],
                            "value": global_peak["smooth"][REPETITION_REFERENCE], "unit": "deg",
                            "reference": REPETITION_REFERENCE,
                            "in_completed_repetition": any(rep["start_frame"] <= global_peak["frame"] <= rep["end_frame"] for rep in reps)} if global_peak else None,
            "dynamics": {"reference": REPETITION_REFERENCE, "series": "smooth", "velocity_unit": "deg/s",
                         "time_unit": "s", "repetitions": dynamics, "interpretation": "observed_timing_not_pain_or_impingement_diagnosis"},
            "versions": dict(VERSIONS)}
