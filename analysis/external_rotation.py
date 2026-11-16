"""Experimental frontal active external rotation, separate from elevation metrics.

The signed asin(p/L) approximation uses the contralateral hanging forearm as
image scale. It assumes frontal placement, horizontal test forearm, elbow 90°,
similar forearm lengths and negligible perspective. These assumptions cannot
all be checked from one RGB view. No clinical disease classification is made.

All geometry gates and temporal constants below are *engineering pilot rules*,
not validated disease thresholds or a guarantee of anatomic pose correctness.
The 59.1° candidate came from Kinect, not from this RGB implementation:
https://doi.org/10.1371/journal.pone.0129398
The frontal projection method and its limitations are described in:
https://doi.org/10.1177/17585732251360746
"""
from __future__ import annotations

from collections import deque
import csv
from importlib.metadata import PackageNotFoundError, version
import json
import math
from pathlib import Path
import subprocess
import time
from typing import Callable

import cv2
import numpy as np

from analysis.common import KEYPOINT_NAMES
from analysis.pose import PoseEstimator
from analysis.protocols import EXTERNAL_ROTATION_PROTOCOL
from analysis.video_frames import inspect_video, iter_frames

METRIC = "external_rotation_deg"
REFERENCE = "contralateral_forearm_projection"
MOTION_REFERENCE = "forearm_projection_phase"
METRIC_VERSION = "external-rotation-2d-v4"
QUALITY_VERSION = "external-rotation-pilot-v4"
CONFIDENCE = 0.5
MIN_SEGMENT_PIXELS = 20.0
MAX_FOREARM_VERTICAL_RATIO = 0.20
MAX_REFERENCE_HORIZONTAL_RATIO = 0.25
MAX_UPPERARM_HORIZONTAL_RATIO = 0.30
MAX_SHOULDER_VERTICAL_RATIO = 0.20
MIN_SHOULDER_UPPERARM_RATIO = 0.50
MAX_GAP_SECONDS = 0.5
SMOOTH_WINDOW_SECONDS = 0.15
REFERENCE_WINDOW_SECONDS = 0.5
MAX_REFERENCE_CHANGE_RATIO = 0.15
MAX_GEOMETRY_GAP_SECONDS = 0.15
MIN_MOVEMENT_SECONDS = 0.75
MIN_EXCURSION_SECONDS = 0.3
STILL_SECONDS = 0.25
STILL_RANGE_DEG = 3.0
MIN_EXCURSION_DEG = 5.0
RETURN_TOLERANCE_DEG = 3.0
RETURN_HOLD_SECONDS = 0.15
RETURN_EXCURSION_FRACTION = 0.15
MIN_MOVEMENT_CLUSTER_RATIO = 3.0
MIN_REPETITIONS_FOR_COMPARISON = 3
MIN_COVERAGE_FOR_COMPARISON = 0.7
THRESHOLD_DEG = 59.1
LIMITATIONS = [
    "single_rgb_projection_not_kinect_depth",
    "true_elbow_flexion_and_depth_not_verified",
    "frontal_body_rotation_not_fully_verifiable",
    "contralateral_forearm_length_symmetry_assumed",
    "perspective_and_camera_roll_not_corrected",
    "external_rotation_above_90_not_resolved_by_asin",
    "measurement_error_not_yet_validated",
    "literature_threshold_not_validated_for_smartphone",
    "engineering_quality_not_accuracy_probability",
]


def _point(kp, name: str, width: int, height: int):
    if kp is None or np.asarray(kp).shape != (17, 3):
        return None, f"{name}_missing_or_occluded"
    p = np.asarray(kp[KEYPOINT_NAMES.index(name)], dtype=float)
    if not np.isfinite(p).all() or p[2] < CONFIDENCE:
        return None, f"{name}_missing_or_occluded"
    if not (0 <= p[0] < width and 0 <= p[1] < height):
        return None, f"{name}_outside_frame"
    if min(p[0], width - p[0]) < width * .02 or min(p[1], height - p[1]) < height * .02:
        return None, f"{name}_near_frame_edge"
    return p[:2], None


def calculate_external_rotation(kp, side: str, width: int, height: int,
                                reference_length_px: float | None = None) -> dict:
    """Return angle or missing with auditable geometry; never clip asin inputs."""
    if side not in ("left", "right"):
        raise ValueError("측정 팔은 left/right이어야 합니다.")
    other = "left" if side == "right" else "right"
    points, reasons = {}, []
    for arm in (side, other):
        for part in ("shoulder", "elbow", "wrist"):
            name = f"{arm}_{part}"
            points[name], failure = _point(kp, name, width, height)
            if failure:
                reasons.append(failure)
    result = {"angle_deg": None, "reasons": reasons, "projection_px": None,
              "reference_length_px": None, "projection_ratio": None,
              "forearm_vertical_ratio": None, "reference_horizontal_ratio": None,
              "upperarm_horizontal_ratio": None, "shoulder_vertical_ratio": None,
              "upperarm_direction_deg": None, "motion_phase_deg": None,
              "motion_reference_length_px": None}
    if reasons:
        return result
    shoulder, elbow, wrist = (points[f"{side}_{part}"] for part in ("shoulder", "elbow", "wrist"))
    other_shoulder, other_elbow, other_wrist = (points[f"{other}_{part}"] for part in ("shoulder", "elbow", "wrist"))
    reference = other_wrist - other_elbow
    upperarm = elbow - shoulder
    reference_length, upperarm_length = float(np.linalg.norm(reference)), float(np.linalg.norm(upperarm))
    shoulder_width = abs(float(shoulder[0] - other_shoulder[0]))
    if min(reference_length, upperarm_length, shoulder_width) < MIN_SEGMENT_PIXELS:
        reasons.append("external_rotation_geometry_too_small")
        return result
    # Anatomical shoulder ordering sets outward direction even for mirrored pixels.
    direction = 1.0 if shoulder[0] > other_shoulder[0] else -1.0
    projection = float(wrist[0] - elbow[0]) * direction
    scale = reference_length if reference_length_px is None else reference_length_px
    if not math.isfinite(scale) or scale < MIN_SEGMENT_PIXELS:
        reasons.append("external_rotation_geometry_too_small")
        return result
    ratio = projection / scale
    result.update(projection_px=projection, reference_length_px=scale,
                  projection_ratio=ratio,
                  forearm_vertical_ratio=abs(float(wrist[1] - elbow[1])) / reference_length,
                  reference_horizontal_ratio=abs(float(reference[0])) / reference_length,
                  upperarm_horizontal_ratio=abs(float(upperarm[0])) / upperarm_length,
                  shoulder_vertical_ratio=abs(float(shoulder[1] - other_shoulder[1])) / shoulder_width,
                  upperarm_direction_deg=math.degrees(math.atan2(direction * float(upperarm[0]), float(upperarm[1]))),
                  # Monotonic projection signal for cycle timing ONLY. It is
                  # not an external-rotation angle and never replaces asin.
                  motion_phase_deg=math.degrees(math.atan2(projection, scale)),
                  motion_reference_length_px=scale)
    if abs(ratio) > 1.0:
        reasons.append("external_rotation_projection_out_of_domain")
    if result["forearm_vertical_ratio"] > MAX_FOREARM_VERTICAL_RATIO:
        reasons.append("external_rotation_forearm_not_horizontal")
    if reference[1] <= 0 or result["reference_horizontal_ratio"] > MAX_REFERENCE_HORIZONTAL_RATIO:
        reasons.append("external_rotation_reference_arm_not_hanging")
    other_upperarm = other_elbow - other_shoulder
    other_upperarm_length = float(np.linalg.norm(other_upperarm))
    if other_upperarm_length < MIN_SEGMENT_PIXELS or other_upperarm[1] <= 0 or abs(float(other_upperarm[0])) / max(other_upperarm_length, 1e-6) > MAX_UPPERARM_HORIZONTAL_RATIO:
        if "external_rotation_reference_arm_not_hanging" not in reasons:
            reasons.append("external_rotation_reference_arm_not_hanging")
    if upperarm[1] <= 0:
        reasons.append("external_rotation_upperarm_not_down")
        result["motion_phase_deg"] = None
    if result["shoulder_vertical_ratio"] > MAX_SHOULDER_VERTICAL_RATIO:
        reasons.append("external_rotation_shoulders_or_camera_tilted")
    if shoulder_width / upperarm_length < MIN_SHOULDER_UPPERARM_RATIO:
        reasons.append("external_rotation_front_view_not_established")
    if not reasons:
        result["angle_deg"] = math.degrees(math.asin(ratio))
    return result


class ExternalRotationTracker:
    """Stabilize visible coordinates before geometry, without filling detections.

    Raw confidence/visibility checks always run first. All history is discarded
    at tracking loss, discontinuity or an abrupt scale change. Reference length
    uses only observations of a hanging contralateral arm, never the selected
    arm's projection (which would force out-of-domain ratios into range).
    """

    def __init__(self, side: str, width: int, height: int):
        self.side, self.width, self.height = side, width, height
        self.coordinates, self.lengths = deque(), deque()
        self.previous_time = self.previous_duration = None
        self.motion_reference_length = None

    def reset(self):
        self.coordinates.clear()
        self.lengths.clear()
        self.motion_reference_length = None

    def update(self, kp, timestamp: float, duration: float, tracking_reason=None) -> dict:
        raw = calculate_external_rotation(kp, self.side, self.width, self.height)
        discontinuity = self.previous_time is not None and (
            timestamp <= self.previous_time or timestamp - self.previous_time >= MAX_GAP_SECONDS
            or self.previous_duration >= MAX_GAP_SECONDS)
        self.previous_time, self.previous_duration = timestamp, duration
        invalid_detection = any(not r.startswith("external_rotation_") for r in raw["reasons"])
        if discontinuity or invalid_detection or tracking_reason:
            self.reset()
        if invalid_detection or tracking_reason:
            geometry = {**raw, "reasons": list(raw["reasons"]), "raw_geometry": raw}
            if tracking_reason:
                geometry["reasons"].append(tracking_reason)
                geometry["angle_deg"] = None
                geometry["motion_phase_deg"] = None
            return geometry

        raw_length = raw["reference_length_px"]
        scale_discontinuity = False
        if raw_length is not None and self.lengths:
            previous_length = float(np.median([length for _, length in self.lengths]))
            if abs(raw_length / previous_length - 1) > MAX_REFERENCE_CHANGE_RATIO:
                scale_discontinuity = True
                self.reset()
        self.coordinates.append((timestamp, np.array(kp, dtype=float, copy=True)))
        while self.coordinates and timestamp - self.coordinates[0][0] > SMOOTH_WINDOW_SECONDS:
            self.coordinates.popleft()
        stabilized = np.array(kp, dtype=float, copy=True)
        stabilized[:, :2] = np.median([points[:, :2] for _, points in self.coordinates], axis=0)
        geometry = calculate_external_rotation(stabilized, self.side, self.width, self.height)
        # A current reference-arm violation must not be hidden by old length data.
        if "external_rotation_reference_arm_not_hanging" in raw["reasons"]:
            self.lengths.clear()
        elif geometry["reference_length_px"] is not None and "external_rotation_reference_arm_not_hanging" not in geometry["reasons"]:
            self.lengths.append((timestamp, geometry["reference_length_px"]))
        while self.lengths and timestamp - self.lengths[0][0] > REFERENCE_WINDOW_SECONDS:
            self.lengths.popleft()
        if self.lengths:
            geometry = calculate_external_rotation(stabilized, self.side, self.width, self.height,
                reference_length_px=float(np.median([length for _, length in self.lengths])))
        # Cycle timing uses a fixed scale for this uninterrupted track. Moving
        # only the reference arm must not manufacture a test-arm excursion.
        if self.motion_reference_length is None and self.lengths:
            self.motion_reference_length = float(np.median([length for _, length in self.lengths]))
        geometry["motion_reference_length_px"] = self.motion_reference_length
        if geometry["motion_phase_deg"] is not None:
            geometry["motion_phase_deg"] = (math.degrees(math.atan2(geometry["projection_px"], self.motion_reference_length))
                if self.motion_reference_length is not None and not scale_discontinuity else None)
        geometry["raw_geometry"] = raw
        return geometry


def add_time_series(rows: list[dict]) -> None:
    """Short causal medians; reset on every unavailable sample or timestamp gap."""
    history = deque()
    phase_history = deque()
    previous = None
    for row in rows:
        t, value = row["time_s"], row["raw"].get(METRIC)
        gap = previous is not None and (t <= previous["time_s"] or t - previous["time_s"] >= MAX_GAP_SECONDS
                                       or previous["duration_s"] >= MAX_GAP_SECONDS)
        if gap or value is None:
            history.clear()
        phase = row.get("geometry", {}).get("motion_phase_deg") if "geometry" in row else value
        if gap or phase is None:
            phase_history.clear()
        if phase is not None:
            phase_history.append((t, phase))
            while phase_history and t - phase_history[0][0] > SMOOTH_WINDOW_SECONDS:
                phase_history.popleft()
        row["motion_phase"] = float(np.median([x[1] for x in phase_history])) if phase_history else None
        if value is not None:
            history.append((t, value))
            while history and t - history[0][0] > SMOOTH_WINDOW_SECONDS:
                history.popleft()
        row["smooth"] = {METRIC: float(np.median([x[1] for x in history])) if history else None}
        # A median immediately after a missing sample can contain just one
        # angle. Keep it in the trace, but do not promote it to a repetition's
        # maximum until a complete, continuously valid window supports it.
        # The phase window must contain those same valid observations: phase
        # history deliberately survives geometry failures while angle history
        # does not, so their delays can differ during reacquisition.
        row["angle_support_seconds"] = (max(0., t + min(row["duration_s"], MAX_GAP_SECONDS)
            - history[0][0]) if history else 0.)
        row["angle_supported"] = bool(len(history) >= 2 and phase_history
            and 0 < row["duration_s"] < MAX_GAP_SECONDS
            and row["angle_support_seconds"] >= SMOOTH_WINDOW_SECONDS - 1e-6
            and history[0][0] <= phase_history[0][0] + 1e-9)
        row["velocity"] = {"raw": {METRIC: None}, "smooth": {METRIC: None}}
        row["velocity_reason"] = "missing_or_discontinuous_samples"
        if previous is not None and not gap and value is not None and previous["raw"].get(METRIC) is not None:
            dt = t - previous["time_s"]
            if dt > 0:
                for kind in ("raw", "smooth"):
                    row["velocity"][kind][METRIC] = (row[kind][METRIC] - previous[kind][METRIC]) / dt
                row["velocity_reason"] = None
        previous = row


def detect_repetitions(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    """Detect observed projection cycles independently of measurable peak angle.

    atan(p/L) is only a monotonic timing signal, never a replacement angle.
    Missing landmarks/time still break a cycle. Geometry failures retain their
    missing angle and can make a completed cycle's peak unmeasurable.
    """
    reps, attempts, still = [], [], deque()
    base, active, previous, return_since = None, None, None, None
    recovery_ceiling, recovery_attempt, pending = None, None, None
    transient_geometry = {
        "external_rotation_forearm_not_horizontal",
        "external_rotation_reference_arm_not_hanging",
        "external_rotation_shoulders_or_camera_tilted",
        "external_rotation_front_view_not_established",
    }

    def phase(row):
        return row.get("motion_phase", row["smooth"].get(METRIC))

    def measured(row):
        return row["smooth"].get(METRIC)

    def upperarm(row):
        return row.get("geometry", {}).get("upperarm_direction_deg")

    def observe(row):
        if phase(row) > phase(active["peak"]):
            active["peak"] = row
        if measured(row) is None:
            active["missing_angle_seconds"] += row["duration_s"]
        elif active["angle_peak"] is None or measured(row) > measured(active["angle_peak"]):
            active["angle_peak"] = row
        if measured(row) is not None and row.get("angle_supported", False):
            active["supported_phase_peak"] = max(active["supported_phase_peak"], phase(row))
            if active["supported_angle_peak"] is None or measured(row) > measured(active["supported_angle_peak"]):
                active["supported_angle_peak"] = row
        if upperarm(row) is not None and active["upperarm_start"] is not None:
            active["upperarm_change"] = max(active["upperarm_change"], abs(upperarm(row) - active["upperarm_start"]))

    def finish(end: dict, status: str, reason: str | None):
        nonlocal active, return_since, pending
        if active is None:
            pending = None
            return
        start, peak = active["start"], active["peak"]
        if status == "completed":
            if (end["time_s"] - active["motion_start"] < MIN_MOVEMENT_SECONDS
                    or active["excursion_seconds"] < MIN_EXCURSION_SECONDS):
                status, reason = "excluded", "external_rotation_motion_too_brief"
            elif any(max(g["before_angle_deg"], g["after_angle_deg"]) >= phase(peak) - STILL_RANGE_DEG
                     for g in active["gaps"]):
                status, reason = "excluded", "external_rotation_invalid_frame_in_attempt"
        angle_peak = active["angle_peak"]
        observed_peak = measured(angle_peak) if angle_peak is not None else None
        # Missing angles at a LOWER projection do not erase a later, observed
        # maximum. Require continuous angle support at the highest observed
        # projection instead of rejecting any missing sample within 3 degrees.
        # A higher unmeasurable projection still withholds the peak; we never
        # interpolate missing angles or clip out-of-domain asin inputs.
        peak_measurable = (active["supported_angle_peak"] is not None
            and active["supported_phase_peak"] >= phase(peak) - 1e-9)
        peak_sample = active["supported_angle_peak"] if peak_measurable else angle_peak
        supported_peak = measured(peak_sample) if peak_sample is not None else None
        warnings = []
        if active["gaps"]:
            warnings.append("external_rotation_bridged_geometry_gap")
        if active["missing_angle_seconds"] > 0:
            warnings.append("external_rotation_angle_samples_missing")
        if not peak_measurable:
            warnings.append("external_rotation_peak_not_measurable")
        peak_sample = peak_sample if peak_sample is not None else peak
        attempt = {"attempt_no": len(attempts) + 1, "status": status, "reason": reason,
                   "start_frame": start["frame"], "end_frame": end["frame"],
                   "start_time_s": start["time_s"], "end_time_s": end["time_s"],
                   "peak_frame": peak_sample["frame"], "peak_time_s": peak_sample["time_s"],
                   "peak_angle_deg": supported_peak, "observed_peak_angle_deg": observed_peak,
                   "observed_peak_frame": angle_peak["frame"] if angle_peak is not None else None,
                   "observed_peak_time_s": angle_peak["time_s"] if angle_peak is not None else None,
                   "baseline_angle_deg": active["angle_baseline"],
                   "excursion_deg": supported_peak - active["angle_baseline"] if supported_peak is not None and active["angle_baseline"] is not None else None,
                   "phase_excursion_deg": phase(peak) - active["baseline"],
                   "phase_peak_frame": peak["frame"], "phase_peak_time_s": peak["time_s"],
                   "phase_reference": "atan_projection_timing_only",
                   "peak_measurable": peak_measurable, "quality_warnings": warnings,
                   "peak_support": {"method": "continuous_valid_angle_window",
                       "minimum_window_seconds": SMOOTH_WINDOW_SECONDS,
                       "sample_window_seconds": peak_sample.get("angle_support_seconds", 0.),
                       "phase_peak_observed": active["supported_phase_peak"] >= phase(peak) - 1e-9},
                   "missing_angle_seconds": active["missing_angle_seconds"],
                   "geometry_gaps": active["gaps"],
                   "posture": {"reference": "observed_starting_pose",
                       "baseline_upperarm_deg": active["upperarm_start"],
                       "max_upperarm_change_deg": active["upperarm_change"] if active["upperarm_start"] is not None else None,
                       "peak_upperarm_change_deg": upperarm(peak) - active["upperarm_start"] if upperarm(peak) is not None and active["upperarm_start"] is not None else None}}
        attempts.append(attempt)
        if status == "completed":
            rep = {**attempt, "rep_no": len(reps) + 1, "global_peak_frame": peak_sample["frame"],
                   "global_peak_time_s": peak_sample["time_s"],
                   "repetition_reference": MOTION_REFERENCE, "metrics": {}}
            rep["metrics"][METRIC] = {"value": supported_peak if peak_measurable else None,
                "baseline": active["angle_baseline"], "change": None,
                "valid": peak_measurable, "reason": None if peak_measurable else "external_rotation_peak_not_measurable",
                "sample_frame": peak_sample["frame"], "sample_time_s": peak_sample["time_s"], "sample_reference": METRIC}
            reps.append(rep)
        active, return_since, pending = None, None, None

    def interrupt(row: dict, reason: str):
        nonlocal recovery_ceiling, recovery_attempt, base
        interrupted = active is not None
        if active is not None:
            recovery_ceiling = active["baseline"] + max(RETURN_TOLERANCE_DEG,
                (phase(active["peak"]) - active["baseline"]) * RETURN_EXCURSION_FRACTION)
        elif base is not None:
            recovery_ceiling = base["angle"] + RETURN_TOLERANCE_DEG
        finish(row, "excluded", reason)
        if interrupted:
            recovery_attempt = attempts[-1]
        still.clear()
        base = None

    for row in rows:
        t, angle = row["time_s"], phase(row)
        gap = previous is not None and (t <= previous["time_s"] or t - previous["time_s"] >= MAX_GAP_SECONDS
                                       or previous["duration_s"] >= MAX_GAP_SECONDS)
        if gap:
            interrupt(previous or row, "external_rotation_tracking_gap")
        if angle is None:
            reasons = set(row["reasons"].get(METRIC, []))
            if not gap and active is not None and reasons and reasons <= transient_geometry:
                if pending is None:
                    pending = {"time_s": t, "start_frame": row["frame"], "before_angle_deg": phase(previous)}
                return_since = None
                if t + row["duration_s"] - pending["time_s"] <= MAX_GEOMETRY_GAP_SECONDS + 1e-9:
                    previous = row
                    continue
            interrupt(row, "external_rotation_invalid_frame_in_attempt")
            previous = row
            continue
        if pending is not None:
            if t - pending["time_s"] > MAX_GEOMETRY_GAP_SECONDS + 1e-9:
                interrupt(previous or row, "external_rotation_invalid_frame_in_attempt")
            else:
                active["gaps"].append({"start_frame": pending["start_frame"], "end_frame": previous["frame"],
                    "duration_s": t - pending["time_s"], "before_angle_deg": pending["before_angle_deg"], "after_angle_deg": angle})
                pending = None
        previous = row
        if recovery_ceiling is not None and angle > recovery_ceiling:
            if recovery_attempt is not None:
                recovery_attempt.update(end_frame=row["frame"], end_time_s=t)
                if measured(row) is not None and (recovery_attempt["peak_angle_deg"] is None or measured(row) > recovery_attempt["peak_angle_deg"]):
                    recovery_attempt.update(peak_frame=row["frame"], peak_time_s=t, peak_angle_deg=measured(row),
                        observed_peak_frame=row["frame"], observed_peak_time_s=t, observed_peak_angle_deg=measured(row),
                        excursion_deg=measured(row) - recovery_attempt["baseline_angle_deg"] if recovery_attempt["baseline_angle_deg"] is not None else None)
            still.clear()
            continue
        if active is not None:
            observe(row)
            if angle - active["baseline"] >= MIN_EXCURSION_DEG:
                active["excursion_seconds"] += min(row["duration_s"], MAX_GAP_SECONDS)
            return_tolerance = max(RETURN_TOLERANCE_DEG,
                (phase(active["peak"]) - active["baseline"]) * RETURN_EXCURSION_FRACTION)
            if angle <= active["baseline"] + return_tolerance:
                if return_since is None:
                    return_since = t
                if t - return_since >= RETURN_HOLD_SECONDS:
                    finish(row, "completed", None)
                    base = None
                    still.clear()
            else:
                return_since = None
            continue
        if base is not None and angle - base["angle"] >= MIN_EXCURSION_DEG:
            active = {"start": base["row"], "baseline": base["angle"], "angle_baseline": base["measured"],
                      "peak": row, "angle_peak": None,
                      "supported_angle_peak": None, "supported_phase_peak": -math.inf,
                      "missing_angle_seconds": 0., "upperarm_start": base["upperarm"], "upperarm_change": 0.,
                      "motion_start": t, "excursion_seconds": row["duration_s"], "gaps": []}
            observe(row)
            still.clear()
            continue
        still.append(row)
        while len(still) > 1 and t - still[1]["time_s"] >= STILL_SECONDS:
            still.popleft()
        values = [phase(r) for r in still]
        if t - still[0]["time_s"] >= STILL_SECONDS and max(values) - min(values) <= STILL_RANGE_DEG:
            candidate = float(np.median(values))
            if base is None or candidate < base["angle"]:
                observed_angles = [measured(r) for r in still if measured(r) is not None]
                observed_upperarms = [upperarm(r) for r in still if upperarm(r) is not None]
                base = {"row": still[0], "angle": candidate,
                    "measured": float(np.median(observed_angles)) if observed_angles else None,
                    "upperarm": float(np.median(observed_upperarms)) if observed_upperarms else None}
            recovery_ceiling = None
            recovery_attempt = None
    if active is not None:
        finish(rows[-1], "excluded" if pending is not None else "partial",
               "external_rotation_invalid_frame_in_attempt" if pending is not None else "external_rotation_return_not_observed")

    # Separate minor motions only when a clear relative gap and repeated larger
    # cycles exist. No fixed ROM cutoff and no forced/top-three selection.
    ordered = sorted(reps, key=lambda r: r["phase_excursion_deg"])
    splits = [(ordered[i]["phase_excursion_deg"] / max(ordered[i-1]["phase_excursion_deg"], 1e-6), i)
              for i in range(1, len(ordered) - 1)]
    if splits:
        ratio, index = max(splits)
        if ratio >= MIN_MOVEMENT_CLUSTER_RATIO:
            minor = {r["attempt_no"] for r in ordered[:index]}
            for attempt in attempts:
                if attempt["attempt_no"] in minor:
                    attempt.update(status="excluded", reason="external_rotation_minor_movement")
            reps = [r for r in reps if r["attempt_no"] not in minor]
            for number, rep in enumerate(reps, 1):
                rep["rep_no"] = number
    return reps, attempts


def summarize(rows: list[dict], duration: float) -> dict:
    reps, attempts = detect_repetitions(rows)
    valid_rows = [row for row in rows if row["raw"].get(METRIC) is not None]
    coverage = min(1.0, sum(max(0.0, r["duration_s"]) for r in valid_rows if r["duration_s"] < MAX_GAP_SECONDS) / duration) if duration > 0 else 0.0
    longest, current = 0.0, 0.0
    for row in rows:
        current = current + max(0.0, row["duration_s"]) if row["raw"].get(METRIC) is None or row["duration_s"] >= MAX_GAP_SECONDS else 0.0
        longest = max(longest, current)
    reasons = sorted({reason for row in rows for reason in row["reasons"].get(METRIC, [])}
                     | {a["reason"] for a in attempts if a["reason"]}
                     | {reason for rep in reps for reason in rep["quality_warnings"]})
    if not reps:
        reasons.append("external_rotation_no_completed_repetitions")
    elif len(reps) < MIN_REPETITIONS_FOR_COMPARISON:
        reasons.append("external_rotation_fewer_than_three_repetitions")
    if coverage < MIN_COVERAGE_FOR_COMPARISON:
        reasons.append("insufficient_valid_duration")
    measured_reps = [rep for rep in reps if rep["metrics"][METRIC]["valid"]]
    value = float(np.mean([rep["metrics"][METRIC]["value"] for rep in reps])) if reps and len(measured_reps) == len(reps) else None
    if reps and len(measured_reps) != len(reps):
        reasons.append("external_rotation_peak_not_measurable")
    larger_incomplete = [a for a in attempts if a["status"] != "completed"
        and a["reason"] not in {"external_rotation_motion_too_brief", "external_rotation_minor_movement"}
        and a["peak_angle_deg"] is not None
        and a["peak_angle_deg"] > value + max(MIN_EXCURSION_DEG, abs(value) * .25)] if value is not None else []
    # A low average from minor movements must not stand in for larger cycles
    # lost by the estimator. Keep all observed attempts for inspection.
    if any(a["status"] == "excluded" for a in larger_incomplete):
        value = None
        reasons.append("external_rotation_unrepresentative_repetitions")
    elif larger_incomplete:
        reasons.append("external_rotation_incomplete_larger_attempt")
    qualified_reps = [r for r in reps if not r["quality_warnings"]]
    comparison_ready = (value is not None and len(qualified_reps) == len(reps)
        and len(reps) >= MIN_REPETITIONS_FOR_COMPARISON and coverage >= MIN_COVERAGE_FOR_COMPARISON
        and not larger_incomplete)
    status = "unavailable" if value is None else ("available" if comparison_ready else "caution")
    quality = {"status": status, "valid_duration_ratio": coverage, "valid_rep_count": len(measured_reps),
               "longest_missing_seconds": longest, "reasons": sorted(set(reasons)),
               "baseline_valid": bool(reps), "validation_status": "unvalidated"}
    metrics = {METRIC: {"value": value, "baseline": reps[0]["baseline_angle_deg"] if reps else None,
                        "change": None, "unit": "deg", "reference": REFERENCE, "quality": quality}}
    candidates = [row for row in rows if row["smooth"].get(METRIC) is not None]
    peak = max(candidates, key=lambda row: row["smooth"][METRIC]) if candidates else None
    return {"metrics": metrics, "repetitions": reps, "attempts": attempts,
            "repetition_exclusions": [a for a in attempts if a["status"] != "completed"],
            "repetition_reference": MOTION_REFERENCE, "metric_series": "smooth", "repetition_series": "smoothed_projection_phase",
            "summary_method": "mean_of_completed_repetition_peaks",
            "baseline_reference": {"pose": "observed_starting_pose", "zero_corrected": False},
            "global_peak": {"frame": peak["frame"], "time_s": peak["time_s"], "value": peak["smooth"][METRIC],
                            "unit": "deg", "reference": METRIC,
                            "in_completed_repetition": any(r["start_frame"] <= peak["frame"] <= r["end_frame"] for r in reps)} if peak else None,
            "observed_motion": {"max_angle_deg": peak["smooth"][METRIC] if peak else None,
                                "tracked_ratio": coverage, "completed_count": len(reps),
                                "measured_count": len(measured_reps),
                                "minor_movement_count": sum(a["reason"] == "external_rotation_minor_movement" for a in attempts),
                                "partial_count": sum(a["status"] == "partial" for a in attempts),
                                "excluded_count": sum(a["status"] == "excluded" for a in attempts),
                                "reference": REFERENCE},
            "research_reference": {"threshold_deg": THRESHOLD_DEG, "comparator": "lt",
                "purpose": "literature_candidate", "validation_status": "unvalidated",
                "diagnostic_classification": None,
                "threshold_comparison": ("below" if value < THRESHOLD_DEG else "at_or_above") if comparison_ready else "unavailable",
                "doi": "10.1371/journal.pone.0129398", "metric": METRIC,
                "original_performance": {"sensitivity": 1.0, "specificity": .93, "device": "Kinect",
                                         "population": "12_adhesive_capsulitis_shoulders_vs_30_healthy_shoulders",
                                         "scope": "original_study_only_not_this_application"}},
            "repetition_criteria": {"minimum_phase_excursion_deg": MIN_EXCURSION_DEG,
                "phase_return_tolerance_deg": RETURN_TOLERANCE_DEG, "starting_still_seconds": STILL_SECONDS,
                "minimum_movement_seconds": MIN_MOVEMENT_SECONDS, "minimum_excursion_seconds": MIN_EXCURSION_SECONDS,
                "max_off_peak_geometry_gap_seconds": MAX_GEOMETRY_GAP_SECONDS,
                "motion_signal": "atan_projection_timing_only",
                "return_excursion_fraction": RETURN_EXCURSION_FRACTION,
                "minimum_cluster_ratio": MIN_MOVEMENT_CLUSTER_RATIO,
                "minimum_larger_cluster_count": 2,
                "upperarm_reference": "per_cycle_observed_starting_pose_no_absolute_tilt_cutoff",
                "peak_measurement": "maximum_continuously_supported_observed_angle",
                "minimum_peak_support_seconds": SMOOTH_WINDOW_SECONDS,
                "minimum_repetitions_for_reference_comparison": MIN_REPETITIONS_FOR_COMPARISON,
                "validation_status": "unvalidated", "interpretation": "engineering_cycle_detection_not_disease_cutoff"},
            "versions": {"model": "rtmpose-l-body7-384-v1", "metric": METRIC_VERSION,
                         "quality": QUALITY_VERSION, "protocol": EXTERNAL_ROTATION_PROTOCOL}}


def analyze_external_rotation_video(video_path: Path, output_dir: Path, side: str, facing_direction: str,
                                    progress: Callable[[float], None] | None = None, estimator=None) -> dict:
    started = time.perf_counter()
    video_path, output_dir = Path(video_path), Path(output_dir)
    info = inspect_video(video_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    estimator = estimator if estimator is not None else PoseEstimator()
    if hasattr(estimator, "reset"):
        estimator.reset()
    tracker = ExternalRotationTracker(side, info.width, info.height)
    rows, fallback, fallback_index, best_raw = [], None, None, -math.inf
    with (output_dir / "keypoints.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["frame", "time_s", "keypoint", "x", "y", "score", "tracking_reason"])
        writer.writeheader()
        for index, timestamp, duration, frame in iter_frames(video_path, info):
            kp = estimator(frame)
            tracked_reason = getattr(estimator, "last_reason", None)
            geometry = tracker.update(kp, timestamp, duration, tracked_reason)
            rows.append({"frame": index, "time_s": timestamp, "duration_s": duration,
                         "raw": {METRIC: geometry["angle_deg"]}, "reasons": {METRIC: geometry["reasons"]},
                         "geometry": geometry})
            for joint_index, name in enumerate(KEYPOINT_NAMES):
                values = [None] * 3 if kp is None or np.asarray(kp).shape != (17, 3) else [float(v) if np.isfinite(v) else None for v in kp[joint_index]]
                writer.writerow({"frame": index, "time_s": timestamp, "keypoint": name, "x": values[0], "y": values[1], "score": values[2], "tracking_reason": tracked_reason})
            value = geometry["angle_deg"]
            if fallback is None or (value is not None and value > best_raw):
                fallback, fallback_index = frame.copy(), index
                best_raw = value if value is not None else best_raw
            if progress and index % 15 == 0:
                progress(min(.99, (timestamp + duration) / info.duration))
    add_time_series(rows)
    geometry_fields = ["projection_px", "reference_length_px", "projection_ratio", "forearm_vertical_ratio",
                       "reference_horizontal_ratio", "upperarm_horizontal_ratio", "shoulder_vertical_ratio",
                       "upperarm_direction_deg", "motion_phase_deg", "motion_reference_length_px"]
    fields = ["frame", "time_s", "duration_s", "side", "facing_direction", "reference_mode", "repetition_reference",
              f"{METRIC}_raw", f"{METRIC}_smooth", f"{METRIC}_reasons", f"{METRIC}_velocity_raw_deg_s",
              f"{METRIC}_velocity_smooth_deg_s", f"{METRIC}_velocity_reason", *geometry_fields,
              "angle_support_seconds", "angle_supported",
              "unstabilized_angle_deg", "unstabilized_reasons", *[f"unstabilized_{name}" for name in geometry_fields]]
    with (output_dir / "frames.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow({"frame": row["frame"], "time_s": row["time_s"], "duration_s": row["duration_s"],
                "side": side, "facing_direction": facing_direction, "reference_mode": "none", "repetition_reference": MOTION_REFERENCE,
                f"{METRIC}_raw": row["raw"][METRIC], f"{METRIC}_smooth": row["smooth"][METRIC],
                f"{METRIC}_reasons": ";".join(row["reasons"][METRIC]),
                f"{METRIC}_velocity_raw_deg_s": row["velocity"]["raw"][METRIC],
                f"{METRIC}_velocity_smooth_deg_s": row["velocity"]["smooth"][METRIC],
                f"{METRIC}_velocity_reason": row["velocity_reason"],
                "angle_support_seconds": row["angle_support_seconds"], "angle_supported": row["angle_supported"],
                **{name: row["geometry"][name] for name in geometry_fields},
                "unstabilized_angle_deg": row["geometry"]["raw_geometry"]["angle_deg"],
                "unstabilized_reasons": ";".join(row["geometry"]["raw_geometry"]["reasons"]),
                **{f"unstabilized_{name}": row["geometry"]["raw_geometry"][name] for name in geometry_fields}})
    result = summarize(rows, info.duration)
    artifacts = {"keypoints": "keypoints.csv", "frames": "frames.csv", "repetitions": "repetitions.json",
                 "attempts": "attempts.json", "result": "result.json"}
    selected = None
    if result["repetitions"] and result["metrics"][METRIC]["value"] is not None:
        value = result["metrics"][METRIC]["value"]
        selected = min(result["repetitions"], key=lambda rep: abs(rep["peak_angle_deg"] - value))["peak_frame"]
    elif result["global_peak"]:
        selected = result["global_peak"]["frame"]
    representative, representative_index, warnings = fallback, fallback_index, []
    decoded_peak = False
    if selected is not None:
        try:
            decoded = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(video_path), "-map", f"0:{info.stream_index}",
                "-vf", f"select=eq(n\\,{selected})", "-frames:v", "1", "-pix_fmt", "bgr24", "-f", "rawvideo", "pipe:1"],
                capture_output=True, check=True, timeout=120)
            representative = np.frombuffer(decoded.stdout, np.uint8).reshape(info.height, info.width, 3)
            representative_index, decoded_peak = selected, True
        except (subprocess.SubprocessError, ValueError):
            warnings.append("representative_peak_decode_failed_using_observed_raw_peak")
    if representative is not None:
        if cv2.imwrite(str(output_dir / "representative.jpg"), representative):
            artifacts["representative_frame"] = "representative.jpg"
        else:
            warnings.append("representative_frame_save_failed")
    packages = {}
    for package in ("rtmlib", "onnxruntime", "opencv-contrib-python", "numpy"):
        try:
            packages[package] = version(package)
        except PackageNotFoundError:
            packages[package] = "not-installed"
    result.update(duration_seconds=info.duration, frame_count=len(rows), width=info.width, height=info.height,
        source_rotation=info.rotation, movement_id="shoulder_external_rotation", side=side, facing_direction=facing_direction,
        camera_view="front", reference_mode="none", processing_seconds=time.perf_counter() - started,
        artifacts=artifacts, artifact_warnings=warnings, representative_frame=representative_index,
        representative_peak_frame=selected if decoded_peak else None, representative_reference=METRIC,
        representative_series="smooth" if decoded_peak else "raw",
        representative_is_completed_rep_peak=decoded_peak and any(r["peak_frame"] == selected and r["peak_measurable"] for r in result["repetitions"]),
        packages=packages, model_manifest=getattr(estimator, "manifest", None), limitations=LIMITATIONS,
        geometry_criteria={"confidence": CONFIDENCE, "min_segment_pixels": MIN_SEGMENT_PIXELS,
            "coordinate_median_seconds": SMOOTH_WINDOW_SECONDS, "reference_median_seconds": REFERENCE_WINDOW_SECONDS,
            "max_reference_change_ratio": MAX_REFERENCE_CHANGE_RATIO,
            "max_forearm_vertical_ratio": MAX_FOREARM_VERTICAL_RATIO,
            "max_reference_horizontal_ratio": MAX_REFERENCE_HORIZONTAL_RATIO,
            "max_reference_upperarm_horizontal_ratio": MAX_UPPERARM_HORIZONTAL_RATIO,
            "tested_upperarm_reference": "observed_starting_pose",
            "tested_upperarm_absolute_tilt_cutoff": None,
            "max_shoulder_vertical_ratio": MAX_SHOULDER_VERTICAL_RATIO,
            "min_shoulder_upperarm_ratio": MIN_SHOULDER_UPPERARM_RATIO,
            "validation_status": "unvalidated"})
    for filename, data in (("repetitions.json", result["repetitions"]), ("attempts.json", result["attempts"])):
        (output_dir / filename).write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    temporary = output_dir / "result.json.tmp"
    temporary.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    temporary.replace(output_dir / "result.json")
    if progress:
        progress(1.0)
    return result
