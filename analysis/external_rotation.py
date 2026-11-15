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
from analysis.metrics import METRICS as LEGACY_METRICS
from analysis.pose import PoseEstimator
from analysis.protocols import EXTERNAL_ROTATION_PROTOCOL
from analysis.video_frames import inspect_video, iter_frames

METRIC = "external_rotation_deg"
REFERENCE = "contralateral_forearm_projection"
METRIC_VERSION = "external-rotation-2d-v1"
QUALITY_VERSION = "external-rotation-pilot-v1"
CONFIDENCE = 0.5
MIN_SEGMENT_PIXELS = 20.0
MAX_FOREARM_VERTICAL_RATIO = 0.20
MAX_REFERENCE_HORIZONTAL_RATIO = 0.25
MAX_UPPERARM_HORIZONTAL_RATIO = 0.30
MAX_SHOULDER_VERTICAL_RATIO = 0.20
MIN_SHOULDER_UPPERARM_RATIO = 0.50
MAX_GAP_SECONDS = 0.5
SMOOTH_WINDOW_SECONDS = 0.15
STILL_SECONDS = 0.25
STILL_RANGE_DEG = 3.0
MIN_EXCURSION_DEG = 5.0
RETURN_TOLERANCE_DEG = 3.0
RETURN_HOLD_SECONDS = 0.15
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


def calculate_external_rotation(kp, side: str, width: int, height: int) -> dict:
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
              "upperarm_horizontal_ratio": None, "shoulder_vertical_ratio": None}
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
    ratio = projection / reference_length
    result.update(projection_px=projection, reference_length_px=reference_length,
                  projection_ratio=ratio,
                  forearm_vertical_ratio=abs(float(wrist[1] - elbow[1])) / reference_length,
                  reference_horizontal_ratio=abs(float(reference[0])) / reference_length,
                  upperarm_horizontal_ratio=abs(float(upperarm[0])) / upperarm_length,
                  shoulder_vertical_ratio=abs(float(shoulder[1] - other_shoulder[1])) / shoulder_width)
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
    if upperarm[1] <= 0 or result["upperarm_horizontal_ratio"] > MAX_UPPERARM_HORIZONTAL_RATIO:
        reasons.append("external_rotation_upperarm_not_at_side")
    if result["shoulder_vertical_ratio"] > MAX_SHOULDER_VERTICAL_RATIO:
        reasons.append("external_rotation_shoulders_or_camera_tilted")
    if shoulder_width / upperarm_length < MIN_SHOULDER_UPPERARM_RATIO:
        reasons.append("external_rotation_front_view_not_established")
    if not reasons:
        result["angle_deg"] = math.degrees(math.asin(ratio))
    return result


def add_time_series(rows: list[dict]) -> None:
    """Short causal medians; reset on every unavailable sample or timestamp gap."""
    history = deque()
    previous = None
    for row in rows:
        t, value = row["time_s"], row["raw"].get(METRIC)
        gap = previous is not None and (t <= previous["time_s"] or t - previous["time_s"] >= MAX_GAP_SECONDS
                                       or previous["duration_s"] >= MAX_GAP_SECONDS)
        if gap or value is None:
            history.clear()
        if value is not None:
            history.append((t, value))
            while history and t - history[0][0] > SMOOTH_WINDOW_SECONDS:
                history.popleft()
        row["smooth"] = {METRIC: float(np.median([x[1] for x in history])) if history else None}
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
    """Observed excursion and return, independent of any diagnostic angle.

    Any unavailable frame breaks an attempt rather than silently bridging its
    peak. A stable starting pose is required again after missing observations.
    """
    reps, attempts, still = [], [], deque()
    base, active, previous, return_since = None, None, None, None
    recovery_ceiling = None

    def finish(end: dict, status: str, reason: str | None):
        nonlocal active, return_since
        if active is None:
            return
        start, peak = active["start"], active["peak"]
        attempt = {"attempt_no": len(attempts) + 1, "status": status, "reason": reason,
                   "start_frame": start["frame"], "end_frame": end["frame"],
                   "start_time_s": start["time_s"], "end_time_s": end["time_s"],
                   "peak_frame": peak["frame"], "peak_time_s": peak["time_s"],
                   "peak_angle_deg": peak["smooth"][METRIC], "baseline_angle_deg": active["baseline"],
                   "excursion_deg": peak["smooth"][METRIC] - active["baseline"]}
        attempts.append(attempt)
        if status == "completed":
            rep = {**attempt, "rep_no": len(reps) + 1, "global_peak_frame": peak["frame"],
                   "global_peak_time_s": peak["time_s"], "relative_peak_frame": None,
                   "repetition_reference": METRIC, "metrics": {}}
            for name in (*LEGACY_METRICS, METRIC):
                valid = name == METRIC
                rep["metrics"][name] = {"value": peak["smooth"][METRIC] if valid else None,
                    "baseline": active["baseline"] if valid else None, "change": None,
                    "valid": valid, "reason": None if valid else "not_applicable_to_external_rotation",
                    "sample_frame": peak["frame"] if valid else None,
                    "sample_time_s": peak["time_s"] if valid else None, "sample_reference": METRIC}
            reps.append(rep)
        active, return_since = None, None

    for row in rows:
        t, angle = row["time_s"], row["smooth"].get(METRIC)
        gap = previous is not None and (t <= previous["time_s"] or t - previous["time_s"] >= MAX_GAP_SECONDS
                                       or previous["duration_s"] >= MAX_GAP_SECONDS)
        if gap or angle is None:
            if active is not None:
                recovery_ceiling = active["baseline"] + RETURN_TOLERANCE_DEG
            elif base is not None:
                recovery_ceiling = base["angle"] + RETURN_TOLERANCE_DEG
            finish(previous or row, "excluded", "external_rotation_tracking_gap" if gap else "external_rotation_invalid_frame_in_attempt")
            still.clear()
            base = None
            previous = row
            continue
        previous = row
        # An interrupted excursion must return to its observed start before a
        # new cycle can begin. A reacquired mid-excursion plateau is not a start.
        if recovery_ceiling is not None and angle > recovery_ceiling:
            still.clear()
            continue
        if active is not None:
            if angle > active["peak"]["smooth"][METRIC]:
                active["peak"] = row
            if angle <= active["baseline"] + RETURN_TOLERANCE_DEG:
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
            active = {"start": base["row"], "baseline": base["angle"], "peak": row}
            still.clear()
            continue
        still.append(row)
        while len(still) > 1 and t - still[1]["time_s"] >= STILL_SECONDS:
            still.popleft()
        values = [r["smooth"][METRIC] for r in still]
        if t - still[0]["time_s"] >= STILL_SECONDS and max(values) - min(values) <= STILL_RANGE_DEG:
            candidate = float(np.median(values))
            # Freeze the start while moving outward: repeatedly updating it
            # would chase slow motion and erase an otherwise valid excursion.
            if base is None or candidate < base["angle"]:
                base = {"row": still[0], "angle": candidate}
            recovery_ceiling = None
    if active is not None:
        finish(rows[-1], "partial", "external_rotation_return_not_observed")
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
                     | {a["reason"] for a in attempts if a["reason"]})
    if not reps:
        reasons.append("external_rotation_no_completed_repetitions")
    elif len(reps) < MIN_REPETITIONS_FOR_COMPARISON:
        reasons.append("external_rotation_fewer_than_three_repetitions")
    if coverage < MIN_COVERAGE_FOR_COMPARISON:
        reasons.append("insufficient_valid_duration")
    value = float(np.mean([rep["metrics"][METRIC]["value"] for rep in reps])) if reps else None
    status = "unavailable" if value is None else ("available" if len(reps) >= 3 and coverage >= MIN_COVERAGE_FOR_COMPARISON else "caution")
    quality = {"status": status, "valid_duration_ratio": coverage, "valid_rep_count": len(reps),
               "longest_missing_seconds": longest, "reasons": sorted(set(reasons)),
               "baseline_valid": bool(reps), "validation_status": "unvalidated"}
    metrics = {name: {"value": None, "baseline": None, "change": None,
               "unit": "ratio" if name == "shoulder_rise_ratio" else "deg", "reference": None,
               "quality": {**quality, "status": "unavailable", "valid_duration_ratio": 0.0,
                           "valid_rep_count": 0, "baseline_valid": False,
                           "reasons": ["not_applicable_to_external_rotation"]}}
               for name in LEGACY_METRICS}
    metrics[METRIC] = {"value": value, "baseline": reps[0]["baseline_angle_deg"] if reps else None,
                       "change": None, "unit": "deg", "reference": REFERENCE, "quality": quality}
    candidates = [row for row in rows if row["smooth"].get(METRIC) is not None]
    peak = max(candidates, key=lambda row: row["smooth"][METRIC]) if candidates else None
    comparison_ready = value is not None and len(reps) >= MIN_REPETITIONS_FOR_COMPARISON and coverage >= MIN_COVERAGE_FOR_COMPARISON
    return {"metrics": metrics, "repetitions": reps, "attempts": attempts,
            "repetition_exclusions": [a for a in attempts if a["status"] != "completed"],
            "repetition_reference": METRIC, "metric_series": "smooth", "repetition_series": "smooth",
            "summary_method": "mean_of_completed_repetition_peaks",
            "baseline_reference": {"pose": "observed_starting_pose", "zero_corrected": False},
            "global_peak": {"frame": peak["frame"], "time_s": peak["time_s"], "value": peak["smooth"][METRIC],
                            "unit": "deg", "reference": METRIC,
                            "in_completed_repetition": any(r["start_frame"] <= peak["frame"] <= r["end_frame"] for r in reps)} if peak else None,
            "observed_motion": {"max_angle_deg": peak["smooth"][METRIC] if peak else None,
                                "tracked_ratio": coverage, "completed_count": len(reps),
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
            "repetition_criteria": {"minimum_excursion_deg": MIN_EXCURSION_DEG,
                "return_tolerance_deg": RETURN_TOLERANCE_DEG, "starting_still_seconds": STILL_SECONDS,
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
    rows, fallback, fallback_index, best_raw = [], None, None, -math.inf
    with (output_dir / "keypoints.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["frame", "time_s", "keypoint", "x", "y", "score", "tracking_reason"])
        writer.writeheader()
        for index, timestamp, duration, frame in iter_frames(video_path, info):
            kp = estimator(frame)
            tracked_reason = getattr(estimator, "last_reason", None)
            geometry = calculate_external_rotation(kp, side, info.width, info.height)
            if tracked_reason:
                geometry["reasons"].append(tracked_reason)
                geometry["angle_deg"] = None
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
                       "reference_horizontal_ratio", "upperarm_horizontal_ratio", "shoulder_vertical_ratio"]
    fields = ["frame", "time_s", "duration_s", "side", "facing_direction", "reference_mode", "repetition_reference",
              f"{METRIC}_raw", f"{METRIC}_smooth", f"{METRIC}_reasons", f"{METRIC}_velocity_raw_deg_s",
              f"{METRIC}_velocity_smooth_deg_s", f"{METRIC}_velocity_reason", *geometry_fields]
    with (output_dir / "frames.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow({"frame": row["frame"], "time_s": row["time_s"], "duration_s": row["duration_s"],
                "side": side, "facing_direction": facing_direction, "reference_mode": "none", "repetition_reference": METRIC,
                f"{METRIC}_raw": row["raw"][METRIC], f"{METRIC}_smooth": row["smooth"][METRIC],
                f"{METRIC}_reasons": ";".join(row["reasons"][METRIC]),
                f"{METRIC}_velocity_raw_deg_s": row["velocity"]["raw"][METRIC],
                f"{METRIC}_velocity_smooth_deg_s": row["velocity"]["smooth"][METRIC],
                f"{METRIC}_velocity_reason": row["velocity_reason"],
                **{name: row["geometry"][name] for name in geometry_fields}})
    result = summarize(rows, info.duration)
    artifacts = {"keypoints": "keypoints.csv", "frames": "frames.csv", "repetitions": "repetitions.json",
                 "attempts": "attempts.json", "result": "result.json"}
    selected = None
    if result["repetitions"]:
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
        representative_is_completed_rep_peak=decoded_peak and any(r["peak_frame"] == selected for r in result["repetitions"]),
        packages=packages, model_manifest=getattr(estimator, "manifest", None), limitations=LIMITATIONS,
        geometry_criteria={"confidence": CONFIDENCE, "min_segment_pixels": MIN_SEGMENT_PIXELS,
            "max_forearm_vertical_ratio": MAX_FOREARM_VERTICAL_RATIO,
            "max_reference_horizontal_ratio": MAX_REFERENCE_HORIZONTAL_RATIO,
            "max_upperarm_horizontal_ratio": MAX_UPPERARM_HORIZONTAL_RATIO,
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
