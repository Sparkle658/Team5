"""Legacy v1 blind labels: shoulder, elbow, hip, ear; no model outputs are loaded.

For marker-free v2 recordings use `analysis.label_tool_v2` instead.

This GUI is retained for existing shoulder-flexion-side-v1 records. It does NOT
validate the current camera-vertical upper-body measurements.

a/d: previous/next frame; A/D: ten frames; n/p: next/previous predetermined frame;
b/u/m: baseline/uniform/manual peak; 1..5: repetition; s: save; c: clear; q: quit.
Mark the same baseline/uniform frames independently. Peak frames are chosen by each
rater, with the same repetition number. A hidden ear is left unlabelled.
"""
from __future__ import annotations

import argparse
import csv
import math
from pathlib import Path
import subprocess

import cv2
import numpy as np

from analysis.common import KEYPOINT_NAMES, angle_between
from analysis.video_frames import inspect_video

# Freeze the legacy definition rather than reinterpret old labels with v2.
METRICS = ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg")
LEGACY_METRIC_VERSION = "2d-angles-v1"
WINDOW = "Team5 legacy v1 blind manual labels"


def calculate_metrics(kp: np.ndarray, side: str, facing_direction: str, width: int, height: int):
    """Original v1 shoulder/hip formulas, only for legacy manual labels."""
    if side not in ("left", "right") or facing_direction not in ("left", "right"):
        raise ValueError("side and facing_direction must be left or right")
    values = dict.fromkeys(METRICS)
    reasons = {name: [] for name in METRICS}
    points = {part: kp[KEYPOINT_NAMES.index(f"{side}_{part}")] for part in ("shoulder", "elbow", "hip", "ear")}
    required = (("shoulder", "elbow", "hip"), ("shoulder", "hip"), ("ear", "shoulder", "hip"))
    sign = 1 if facing_direction == "right" else -1
    for name, parts in zip(METRICS, required):
        for part in parts:
            point = points[part]
            if not np.isfinite(point).all() or point[2] < 0.3:
                reasons[name].append(f"{part}_missing_or_occluded")
            elif not (0 <= point[0] < width and 0 <= point[1] < height):
                reasons[name].append(f"{part}_outside_frame")
        if reasons[name]:
            continue
        shoulder, hip = points["shoulder"][:2], points["hip"][:2]
        if np.linalg.norm(shoulder - hip) < 1e-6:
            reasons[name].append("degenerate_body_axis")
            continue
        if name == METRICS[0]:
            value = angle_between(points["elbow"][:2] - shoulder, hip - shoulder)
        elif name == METRICS[1]:
            value = tilt_from_points(shoulder, hip, sign)
        else:
            ear = points["ear"][:2]
            if np.linalg.norm(ear - shoulder) < 1e-6:
                reasons[name].append("degenerate_joint_vector")
                continue
            head_tilt = math.atan2(ear[0] - shoulder[0], shoulder[1] - ear[1])
            body_tilt = math.atan2(shoulder[0] - hip[0], hip[1] - shoulder[1])
            value = ((math.degrees(head_tilt - body_tilt) + 180) % 360 - 180) * sign
        if math.isfinite(value):
            values[name] = value
        else:
            reasons[name].append("degenerate_joint_vector")
    return values, reasons


def tilt_from_points(shoulder, hip, facing: int) -> float:
    return math.degrees(math.atan2(shoulder[0] - hip[0], hip[1] - shoulder[1])) * facing


class LabelState:
    def __init__(self) -> None:
        self.points: list[tuple[int, int]] = []

    def on_mouse(self, event, x, y, flags, param) -> None:
        if event == cv2.EVENT_LBUTTONDOWN:
            if len(self.points) == 4:
                self.points = []
            self.points.append((x, y))


def save_row(path: Path, row: dict) -> None:
    rows = []
    if path.exists():
        with path.open(encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.DictReader(handle))
    key = (str(row["session_id"]), str(row["frame"]), str(row["measurer"]), str(row["tag"]), str(row["rep_no"]))
    rows = [old for old in rows if tuple(str(old.get(k, "")) for k in ("session_id", "frame", "measurer", "tag", "rep_no")) != key]
    rows.append(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    with temporary.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(row))
        writer.writeheader()
        writer.writerows(rows)
    temporary.replace(path)


def main() -> None:
    parser = argparse.ArgumentParser(description="기존 v1 기록 전용 어깨·팔꿈치·골반·귀 독립 라벨링 (상체 v2 미지원)")
    parser.add_argument("--video", required=True, type=Path)
    parser.add_argument("--session-id", required=True)
    parser.add_argument("--measurer", required=True)
    parser.add_argument("--side", choices=("left", "right"), required=True)
    parser.add_argument("--facing-direction", choices=("left", "right"), required=True)
    parser.add_argument("--out", required=True, type=Path, help="라벨러별 별도 CSV")
    args = parser.parse_args()
    print("기존 shoulder-flexion-side-v1 기록 전용 도구입니다. 화면 기준 v2 지표 검증에는 사용할 수 없습니다.")
    info = inspect_video(args.video)
    targets = sorted(set([min(range(len(info.timestamps)), key=lambda i: abs(info.timestamps[i] - t)) for t in [0.5, 1.5, 2.5] + list(np.linspace(3, max(3, info.duration - 0.2), 9))]))
    state, index, rep_no, tag = LabelState(), targets[0], 0, "baseline"
    cv2.namedWindow(WINDOW)
    cv2.setMouseCallback(WINDOW, state.on_mouse)
    cached_index, frame = None, None
    try:
        while True:
            if index != cached_index:
                output = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(args.video), "-map", f"0:{info.stream_index}", "-vf", f"select=eq(n\\,{index})", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"], capture_output=True, check=True, timeout=90).stdout
                frame = np.frombuffer(output, np.uint8).reshape(info.height, info.width, 3).copy()
                cached_index = index
                state.points = []
            view = frame.copy()
            for label, point in zip(("shoulder", "elbow", "hip", "ear"), state.points):
                cv2.circle(view, point, 5, (0, 255, 255), -1)
                cv2.putText(view, label, point, cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1)
            cv2.putText(view, f"frame {index} t={info.timestamps[index]:.3f}s tag={tag} rep={rep_no}", (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)
            cv2.putText(view, "click shoulder > elbow > hip > ear; s save; a/d step; n/p target; b/u/m tag", (10, 50), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 1)
            cv2.imshow(WINDOW, view)
            key = cv2.waitKey(30) & 0xFF
            if key in (ord("q"), 27):
                break
            if key in (ord("a"), ord("d"), ord("A"), ord("D")):
                index = max(0, min(len(info.timestamps) - 1, index + {ord("a"): -1, ord("d"): 1, ord("A"): -10, ord("D"): 10}[key]))
            elif key in (ord("n"), ord("p")):
                options = [i for i in targets if i > index] if key == ord("n") else [i for i in targets if i < index]
                if options:
                    index = min(options) if key == ord("n") else max(options)
            elif key in (ord("b"), ord("u"), ord("m")):
                tag = {ord("b"): "baseline", ord("u"): "uniform", ord("m"): "peak"}[key]
            elif ord("1") <= key <= ord("5"):
                rep_no = key - ord("0")
            elif key == ord("c"):
                state.points = []
            elif key == ord("s"):
                if len(state.points) < 3 or (tag == "peak" and rep_no == 0):
                    print("어깨·팔꿈치·골반을 표시하고, 최대 거상은 반복 번호를 선택하세요.")
                    continue
                kp = np.zeros((17, 3), dtype=float)
                for part, point in zip(("shoulder", "elbow", "hip", "ear"), state.points):
                    kp[KEYPOINT_NAMES.index(f"{args.side}_{part}")] = (*point, 1)
                metrics, _ = calculate_metrics(kp, args.side, args.facing_direction, info.width, info.height)
                row = {"session_id": args.session_id, "frame": index, "time_s": info.timestamps[index], "measurer": args.measurer, "side": args.side, "facing_direction": args.facing_direction, "tag": tag, "rep_no": rep_no if tag == "peak" else 0, "metric_version": LEGACY_METRIC_VERSION, **metrics}
                for i, part in enumerate(("shoulder", "elbow", "hip", "ear")):
                    row[f"{part}_x"] = state.points[i][0] if i < len(state.points) else None
                    row[f"{part}_y"] = state.points[i][1] if i < len(state.points) else None
                save_row(args.out, row)
                print(f"Saved frame {index} ({tag}) to {args.out}")
    finally:
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
