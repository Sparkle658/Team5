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
from analysis.metrics import (DEGREE_METRICS, METRICS, REPETITION_REFERENCE, add_time_series,
                              calculate_metrics, summarize)
from analysis.pose import PoseEstimator
from analysis.protocols import COMFORT_FLEXION_PROTOCOL, MOVEMENT_PROTOCOLS, RAISED_FLEXION_PROTOCOL, resolve_protocol
from analysis.video_frames import inspect_video, iter_frames

def analyze_video(video_path: Path, output_dir: Path, side: Literal["left", "right"], facing_direction: Literal["left", "right"], progress: Callable[[float], None] | None = None, estimator=None, movement_id: str = "shoulder_flexion", capture_protocol: str | None = None) -> dict:
    started = time.perf_counter()
    video_path, output_dir = Path(video_path), Path(output_dir)
    if side not in ("left", "right") or facing_direction not in ("left", "right"):
        raise ValueError("측정 측과 바라보는 방향은 left/right이어야 합니다.")
    if movement_id not in MOVEMENT_PROTOCOLS:
        raise ValueError("지원하지 않는 동작입니다.")
    protocol = resolve_protocol(movement_id, capture_protocol)
    if movement_id == "shoulder_external_rotation":
        from analysis.external_rotation import analyze_external_rotation_video
        return analyze_external_rotation_video(video_path, output_dir, side, facing_direction,
                                                progress=progress, estimator=estimator)
    info = inspect_video(video_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    estimator = estimator if estimator is not None else PoseEstimator()
    if hasattr(estimator, "reset"):
        estimator.reset()
    rows = []
    best_angle = -1.0
    representative = None
    fallback_index = None
    with (output_dir / "keypoints.csv").open("w", newline="", encoding="utf-8-sig") as keyfile:
        keywriter = csv.DictWriter(keyfile, fieldnames=["frame", "time_s", "keypoint", "x", "y", "score", "tracking_reason"])
        keywriter.writeheader()
        for index, timestamp, duration, frame in iter_frames(video_path, info):
            kp = estimator(frame)
            reason = getattr(estimator, "last_reason", None)
            raw, reasons = calculate_metrics(kp, side, facing_direction, info.width, info.height)
            if reason:
                for metric in METRICS:
                    reasons[metric].append(reason)
            rows.append({"frame": index, "time_s": timestamp, "duration_s": duration,
                         "raw": raw, "reasons": reasons})
            # COCO indices 0..10 contain only the head, shoulders, elbows and wrists.
            for joint_index, name in enumerate(KEYPOINT_NAMES[:11]):
                values = [None, None, None] if kp is None else [float(v) if np.isfinite(v) else None for v in kp[joint_index]]
                keywriter.writerow({"frame": index, "time_s": timestamp, "keypoint": name, "x": values[0], "y": values[1], "score": values[2], "tracking_reason": reason})
            angle = raw[REPETITION_REFERENCE]
            if representative is None or (angle is not None and angle > best_angle):
                representative = frame.copy()
                fallback_index = index
                best_angle = angle if angle is not None else best_angle
            if progress and index % 15 == 0:
                progress(min(0.99, (timestamp + duration) / info.duration))
    add_time_series(rows)
    frame_fields = ["frame", "time_s", "duration_s", "side", "facing_direction", "repetition_reference"]
    frame_fields += [f"{metric}_{kind}" for metric in METRICS for kind in ("raw", "smooth", "reasons")]
    frame_fields += [f"{metric}_velocity_{kind}_deg_s" for metric in DEGREE_METRICS for kind in ("raw", "smooth")]
    frame_fields += [f"{metric}_velocity_reason" for metric in DEGREE_METRICS]
    with (output_dir / "frames.csv").open("w", newline="", encoding="utf-8-sig") as framefile:
        writer = csv.DictWriter(framefile, fieldnames=frame_fields)
        writer.writeheader()
        for row in rows:
            record = {"frame": row["frame"], "time_s": row["time_s"], "duration_s": row["duration_s"],
                      "side": side, "facing_direction": facing_direction,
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
    representative_reference = REPETITION_REFERENCE
    usable = [rep for rep in result["repetitions"] if rep["metrics"][REPETITION_REFERENCE]["valid"]]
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
    artifacts = {"keypoints": "keypoints.csv", "frames": "frames.csv", "repetitions": "repetitions.json", "result": "result.json"}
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
                  reference_mode="none",
                  processing_seconds=time.perf_counter() - started, artifacts=artifacts, artifact_warnings=artifact_warnings,
                  representative_peak_frame=representative_index, representative_frame=representative_frame_index,
                  representative_is_completed_rep_peak=(bool(result.get("global_peak", {}).get("in_completed_repetition")) if protocol == COMFORT_FLEXION_PROTOCOL and result.get("global_peak") else representative_index is not None),
                  representative_series=result.get("metric_series", "smooth") if representative_index is not None else "raw",
                  representative_reference=representative_reference,
                  packages=packages, model_manifest=getattr(estimator, "manifest", None),
                  limitations=["2d_projection_only", "upper_body_landmarks_only", "camera_direction_not_verified",
                               "camera_elevation_is_not_thorax_relative_rom",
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
    parser.add_argument("--movement", choices=tuple(MOVEMENT_PROTOCOLS), default="shoulder_flexion")
    parser.add_argument("--capture-protocol", choices=(RAISED_FLEXION_PROTOCOL, COMFORT_FLEXION_PROTOCOL,
                                                     MOVEMENT_PROTOCOLS["shoulder_external_rotation"]), default=None)
    args = parser.parse_args()
    result = analyze_video(args.video, args.output, args.side, args.facing_direction,
                           movement_id=args.movement,
                           capture_protocol=args.capture_protocol)
    print(json.dumps(result["metrics"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
