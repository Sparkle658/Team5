"""Headless shared API/CLI pipeline; result files preserve raw data and version provenance."""
from __future__ import annotations

import argparse
import csv
from importlib.metadata import PackageNotFoundError, version
import json
from pathlib import Path
import subprocess
import time
from typing import Callable, Literal

import cv2
import numpy as np

from analysis.common import KEYPOINT_NAMES
from analysis.markers import ThoraxMarkerTracker
from analysis.metrics import (DEGREE_METRICS, METRICS, REPETITION_REFERENCE, add_time_series,
                              apply_marker_baseline, calculate_metrics, shoulder_projection, summarize)
from analysis.pose import PoseEstimator
from analysis.protocols import COMFORT_FLEXION_PROTOCOL, MOVEMENT_PROTOCOLS, RAISED_FLEXION_PROTOCOL, resolve_protocol
from analysis.video_frames import inspect_video, iter_frames

def analyze_video(video_path: Path, output_dir: Path, side: Literal["left", "right"], facing_direction: Literal["left", "right"], progress: Callable[[float], None] | None = None, estimator=None, reference_mode: Literal["none", "aruco_pair"] = "none", movement_id: str = "shoulder_flexion", capture_protocol: str | None = None) -> dict:
    started = time.perf_counter()
    video_path, output_dir = Path(video_path), Path(output_dir)
    if side not in ("left", "right") or facing_direction not in ("left", "right"):
        raise ValueError("측정 측과 바라보는 방향은 left/right이어야 합니다.")
    if reference_mode not in ("none", "aruco_pair"):
        raise ValueError("상체 기준 모드는 none/aruco_pair이어야 합니다.")
    if movement_id not in MOVEMENT_PROTOCOLS:
        raise ValueError("지원하지 않는 동작입니다.")
    protocol = resolve_protocol(movement_id, capture_protocol)
    # Front view: the arm moves in the image plane, so the camera-vertical arm angle is the
    # abduction angle. Side-of-chest markers are not visible from the front.
    if movement_id in ("shoulder_abduction", "shoulder_external_rotation") and reference_mode != "none":
        raise ValueError("정면 동작은 흉곽 표식 없이 촬영합니다.")
    if movement_id == "shoulder_external_rotation":
        from analysis.external_rotation import analyze_external_rotation_video
        return analyze_external_rotation_video(video_path, output_dir, side, facing_direction,
                                                progress=progress, estimator=estimator)
    info = inspect_video(video_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    estimator = estimator if estimator is not None else PoseEstimator()
    if hasattr(estimator, "reset"):
        estimator.reset()
    marker_tracker = None
    marker_runtime_error = None
    if reference_mode == "aruco_pair":
        try:
            marker_tracker = ThoraxMarkerTracker(side)
        except (RuntimeError, AttributeError, cv2.error) as error:
            marker_runtime_error = str(error)
    rows = []
    best_angle = -1.0
    representative = None
    fallback_index = None
    marker_fields = ["frame", "time_s", "reference_mode", "status", "reason", "detected_ids", "upper", "lower", "upper_corners", "lower_corners", "separation_px", "upward", "shoulder_projection_px"]
    with (output_dir / "keypoints.csv").open("w", newline="", encoding="utf-8-sig") as keyfile, (output_dir / "markers.csv").open("w", newline="", encoding="utf-8-sig") as markerfile:
        keywriter = csv.DictWriter(keyfile, fieldnames=["frame", "time_s", "keypoint", "x", "y", "score", "tracking_reason"])
        markerwriter = csv.DictWriter(markerfile, fieldnames=marker_fields)
        keywriter.writeheader()
        markerwriter.writeheader()
        for index, timestamp, duration, frame in iter_frames(video_path, info):
            kp = estimator(frame)
            reason = getattr(estimator, "last_reason", None)
            marker = {"status": "disabled" if reference_mode == "none" else "unavailable",
                      "reason": "reference_mode_none" if reference_mode == "none" else "marker_runtime_unavailable"}
            if marker_tracker is not None:
                try:
                    marker = marker_tracker(frame, kp, getattr(estimator, "_box", None))
                except cv2.error:
                    marker = {"status": "unavailable", "reason": "marker_detection_failed"}
            raw, reasons = calculate_metrics(kp, side, facing_direction, info.width, info.height, marker)
            if reason:
                for metric in METRICS:
                    reasons[metric].append(reason)
            projection = shoulder_projection(kp, side, info.width, info.height, marker)
            rows.append({"frame": index, "time_s": timestamp, "duration_s": duration,
                         "raw": raw, "reasons": reasons, "marker": marker, "shoulder_projection_px": projection})
            # COCO indices 0..10 contain only the head, shoulders, elbows and wrists.
            for joint_index, name in enumerate(KEYPOINT_NAMES[:11]):
                values = [None, None, None] if kp is None else [float(v) if np.isfinite(v) else None for v in kp[joint_index]]
                keywriter.writerow({"frame": index, "time_s": timestamp, "keypoint": name, "x": values[0], "y": values[1], "score": values[2], "tracking_reason": reason})
            marker_record = {"frame": index, "time_s": timestamp, "reference_mode": reference_mode, "shoulder_projection_px": projection}
            for field in marker_fields[3:-1]:
                value = marker.get(field)
                marker_record[field] = json.dumps(value, allow_nan=False) if isinstance(value, list) else value
            markerwriter.writerow(marker_record)
            angle = raw[REPETITION_REFERENCE]
            if representative is None or (angle is not None and angle > best_angle):
                representative = frame.copy()
                fallback_index = index
                best_angle = angle if angle is not None else best_angle
            if progress and index % 15 == 0:
                progress(min(0.99, (timestamp + duration) / info.duration))
    marker_baseline = apply_marker_baseline(rows, info.duration)
    if protocol == RAISED_FLEXION_PROTOCOL:
        marker_baseline["pose"] = "raised_arm"
    elif protocol == COMFORT_FLEXION_PROTOCOL:
        marker_baseline["pose"] = "comfortable_rest"
    add_time_series(rows)
    frame_fields = ["frame", "time_s", "duration_s", "side", "facing_direction", "reference_mode", "repetition_reference"]
    frame_fields += [f"{metric}_{kind}" for metric in METRICS for kind in ("raw", "smooth", "reasons")]
    frame_fields += [f"{metric}_velocity_{kind}_deg_s" for metric in DEGREE_METRICS for kind in ("raw", "smooth")]
    frame_fields += [f"{metric}_velocity_reason" for metric in DEGREE_METRICS]
    with (output_dir / "frames.csv").open("w", newline="", encoding="utf-8-sig") as framefile:
        writer = csv.DictWriter(framefile, fieldnames=frame_fields)
        writer.writeheader()
        for row in rows:
            record = {"frame": row["frame"], "time_s": row["time_s"], "duration_s": row["duration_s"],
                      "side": side, "facing_direction": facing_direction, "reference_mode": reference_mode,
                      "repetition_reference": REPETITION_REFERENCE}
            for metric in METRICS:
                record.update({f"{metric}_raw": row["raw"][metric], f"{metric}_smooth": row["smooth"][metric],
                               f"{metric}_reasons": ";".join(row["reasons"][metric])})
            for metric in DEGREE_METRICS:
                for kind in ("raw", "smooth"):
                    record[f"{metric}_velocity_{kind}_deg_s"] = row["velocity"][kind][metric]
                record[f"{metric}_velocity_reason"] = row["velocity_reasons"].get(metric)
            writer.writerow(record)
    result = summarize(rows, info.duration, protocol=protocol)
    result["versions"]["protocol"] = protocol
    representative_reference = "arm_trunk_angle_deg"
    usable = [rep for rep in result["repetitions"] if rep["metrics"][representative_reference]["valid"]]
    if not usable:
        representative_reference = REPETITION_REFERENCE
        usable = [rep for rep in result["repetitions"] if rep["metrics"][representative_reference]["valid"]]
    representative_index = None
    representative_frame_index = fallback_index
    artifact_warnings = []
    selected_index = None
    if protocol == COMFORT_FLEXION_PROTOCOL and result.get("global_peak"):
        selected_index = result["global_peak"]["frame"]
        representative_reference = REPETITION_REFERENCE
    elif usable:
        middle = float(np.median([rep["metrics"][representative_reference]["value"] for rep in usable]))
        selected = min(usable, key=lambda rep: abs(rep["metrics"][representative_reference]["value"] - middle))
        selected_index = selected["metrics"][representative_reference]["sample_frame"]
    if selected_index is not None:
        try:
            decoded = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(video_path), "-map", f"0:{info.stream_index}", "-vf", f"select=eq(n\\,{selected_index})", "-frames:v", "1", "-pix_fmt", "bgr24", "-f", "rawvideo", "pipe:1"], capture_output=True, check=True, timeout=120)
            representative = np.frombuffer(decoded.stdout, np.uint8).reshape(info.height, info.width, 3)
            representative_index = selected_index
            representative_frame_index = selected_index
        except (subprocess.SubprocessError, ValueError):
            artifact_warnings.append("representative_peak_decode_failed_using_camera_peak")
            representative_reference = REPETITION_REFERENCE
    artifacts = {"keypoints": "keypoints.csv", "markers": "markers.csv", "frames": "frames.csv", "repetitions": "repetitions.json", "result": "result.json"}
    if representative is not None:
        if cv2.imwrite(str(output_dir / "representative.jpg"), representative):
            artifacts["representative_frame"] = "representative.jpg"
        else:
            artifact_warnings.append("representative_frame_save_failed")
    packages = {}
    for package in ("rtmlib", "onnxruntime", "opencv-contrib-python", "numpy"):
        try:
            packages[package] = version(package)
        except PackageNotFoundError:
            packages[package] = "not-installed"
    result.update(duration_seconds=info.duration, frame_count=len(rows), width=info.width, height=info.height,
                  source_rotation=info.rotation, movement_id=movement_id, side=side, facing_direction=facing_direction,
                  reference_mode=reference_mode, marker_baseline=marker_baseline, marker_runtime_error=marker_runtime_error,
                  processing_seconds=time.perf_counter() - started, artifacts=artifacts, artifact_warnings=artifact_warnings,
                  representative_peak_frame=representative_index, representative_frame=representative_frame_index,
                  representative_is_completed_rep_peak=(bool(result.get("global_peak", {}).get("in_completed_repetition")) if protocol == COMFORT_FLEXION_PROTOCOL and result.get("global_peak") else representative_index is not None),
                  representative_series=result.get("metric_series", "smooth") if representative_index is not None else "raw",
                  representative_reference=representative_reference,
                  packages=packages, model_manifest=getattr(estimator, "manifest", None),
                  limitations=["2d_projection_only", "upper_body_landmarks_only", "camera_direction_not_verified",
                               "camera_elevation_is_not_thorax_relative_rom", "thorax_markers_are_clothing_surface_proxy_not_spine",
                               "head_shoulder_proxy_not_cva", "shoulder_rise_is_not_scapular_rotation",
                               "engineering_quality_not_accuracy_probability", "measurement_error_not_yet_validated"])
    if protocol in (RAISED_FLEXION_PROTOCOL, COMFORT_FLEXION_PROTOCOL):
        result["limitations"].append("raw_landmark_jitter_affects_peak_and_speed")
    if protocol == COMFORT_FLEXION_PROTOCOL:
        result["limitations"].extend(["observed_range_not_maximum_possible_rom", "partial_motion_has_no_inferred_pain_cause"])
        artifacts["attempts"] = "attempts.json"
        (output_dir / "attempts.json").write_text(json.dumps(result["attempts"], ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    (output_dir / "repetitions.json").write_text(json.dumps(result["repetitions"], ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    temporary = output_dir / "result.json.tmp"
    temporary.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    temporary.replace(output_dir / "result.json")
    if progress:
        progress(1.0)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="RTMPose-L 측면 팔 들기 분석")
    parser.add_argument("--video", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--side", choices=("left", "right"), required=True)
    parser.add_argument("--facing-direction", choices=("left", "right"), required=True)
    parser.add_argument("--reference-mode", choices=("none", "aruco_pair"), default="none")
    parser.add_argument("--movement", choices=tuple(MOVEMENT_PROTOCOLS), default="shoulder_flexion")
    parser.add_argument("--capture-protocol", choices=(RAISED_FLEXION_PROTOCOL, COMFORT_FLEXION_PROTOCOL,
                                                     MOVEMENT_PROTOCOLS["shoulder_external_rotation"]), default=None)
    args = parser.parse_args()
    result = analyze_video(args.video, args.output, args.side, args.facing_direction,
                           reference_mode=args.reference_mode, movement_id=args.movement,
                           capture_protocol=args.capture_protocol)
    print(json.dumps(result["metrics"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
