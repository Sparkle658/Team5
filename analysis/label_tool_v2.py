"""Blind manual labels for marker-free v2 recordings: shoulder, elbow, wrist.

Angles are computed with the live pipeline's own `calculate_metrics`, so a manual
label and the model differ only in where the joints were placed:
- arm_elevation_deg: upper arm (shoulder→elbow) against the image vertical
- elbow_angle_deg: shoulder–elbow–wrist (needs the wrist click)
No model output is loaded or shown. Pelvis, ears and thorax markers are not needed.

Keys: a/d previous/next frame, A/D ten frames, n/p next/previous preset frame,
b/u/m tag baseline/uniform/peak, 1..5 repetition number, c clear, s save, q quit.
Both raters label the same baseline/uniform frames; each rater picks every
repetition's highest frame independently (tag m + repetition number).
"""
from __future__ import annotations

import argparse
from pathlib import Path
import subprocess

import cv2
import numpy as np

from analysis.common import KEYPOINT_NAMES
from analysis.label_tool import save_row
from analysis.metrics import calculate_metrics
from analysis.video_frames import inspect_video

LABEL_VERSION = "upper-body-2d-manual-v2"
METRICS = ("arm_elevation_deg", "elbow_angle_deg")
PARTS = ("shoulder", "elbow", "wrist")
WINDOW = "Team5 v2 blind manual labels"


def label_metrics(points: dict[str, tuple[float, float] | None], side: str, width: int, height: int) -> dict[str, float | None]:
    """Same formulas as the analysis worker; a missing wrist leaves the elbow angle empty."""
    if side not in ("left", "right"):
        raise ValueError("side must be left or right")
    kp = np.zeros((17, 3), dtype=float)
    for part, point in points.items():
        if point is not None:
            kp[KEYPOINT_NAMES.index(f"{side}_{part}")] = (point[0], point[1], 1.0)
    # facing_direction only affects thorax/head signs, which v2 labels do not use.
    values, _ = calculate_metrics(kp, side, "right", width, height)
    return {name: values.get(name) for name in METRICS}


def preset_frames(timestamps: list[float], duration: float) -> list[int]:
    """Three baseline frames in the first 3 s, then nine evenly spaced shared frames."""
    times = [0.5, 1.5, 2.5] + list(np.linspace(3, max(3, duration - 0.2), 9))
    return sorted({min(range(len(timestamps)), key=lambda i: abs(timestamps[i] - t)) for t in times})


def build_row(session_id: str, frame: int, time_s: float, measurer: str, side: str, tag: str, rep_no: int,
              points: dict[str, tuple[int, int] | None], width: int, height: int) -> dict:
    row = {"session_id": session_id, "frame": frame, "time_s": time_s, "measurer": measurer, "side": side,
           "tag": tag, "rep_no": rep_no if tag == "peak" else 0, "metric_version": LABEL_VERSION,
           **label_metrics(points, side, width, height)}
    for part in PARTS:
        point = points.get(part)
        row[f"{part}_x"] = point[0] if point else None
        row[f"{part}_y"] = point[1] if point else None
    return row


class LabelState:
    def __init__(self) -> None:
        self.points: list[tuple[int, int]] = []

    def on_mouse(self, event, x, y, flags, param) -> None:
        if event == cv2.EVENT_LBUTTONDOWN:
            if len(self.points) == len(PARTS):
                self.points = []
            self.points.append((x, y))


def main() -> None:
    parser = argparse.ArgumentParser(description="표식 없는 v2 영상용 어깨·팔꿈치·손목 독립 라벨링")
    parser.add_argument("--video", required=True, type=Path)
    parser.add_argument("--session-id", required=True)
    parser.add_argument("--measurer", required=True)
    parser.add_argument("--side", choices=("left", "right"), required=True, help="측정한 팔")
    parser.add_argument("--out", required=True, type=Path, help="라벨러별 별도 CSV")
    args = parser.parse_args()
    info = inspect_video(args.video)
    targets = preset_frames(info.timestamps, info.duration)
    state, index, rep_no, tag = LabelState(), targets[0], 0, "baseline"
    # Portrait phone video (e.g. 1080x1920) is taller than most screens. A resizable window
    # shows the whole frame; OpenCV still reports clicks in original-frame pixels.
    cv2.namedWindow(WINDOW, cv2.WINDOW_NORMAL)
    fit = min(1.0, 900 / info.height, 1600 / info.width)
    cv2.resizeWindow(WINDOW, int(info.width * fit), int(info.height * fit))
    cv2.setMouseCallback(WINDOW, state.on_mouse)
    cached_index, frame = None, None
    try:
        while True:
            if index != cached_index:
                # Same FFmpeg autorotation as the worker, so pixel coordinates match frames.csv.
                output = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(args.video), "-map", f"0:{info.stream_index}",
                                         "-vf", f"select=eq(n\\,{index})", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"],
                                        capture_output=True, check=True, timeout=90).stdout
                frame = np.frombuffer(output, np.uint8).reshape(info.height, info.width, 3).copy()
                cached_index = index
                state.points = []
            view = frame.copy()
            for label, point in zip(PARTS, state.points):
                cv2.circle(view, point, max(5, round(5 / fit)), (0, 255, 255), -1)
                cv2.putText(view, label, point, cv2.FONT_HERSHEY_SIMPLEX, 0.5 / fit, (0, 255, 255), max(1, round(1 / fit)))
            for start, end in zip(state.points, state.points[1:]):  # shoulder–elbow, elbow–wrist
                cv2.line(view, start, end, (0, 255, 255), max(1, round(1 / fit)))
            cv2.putText(view, f"frame {index} t={info.timestamps[index]:.3f}s tag={tag} rep={rep_no}", (10, round(25 / fit)), cv2.FONT_HERSHEY_SIMPLEX, 0.55 / fit, (255, 255, 255), max(2, round(2 / fit)))
            cv2.putText(view, "click shoulder > elbow > wrist(optional); s save; a/d step; n/p preset; b/u/m tag; 1-5 rep", (10, round(50 / fit)), cv2.FONT_HERSHEY_SIMPLEX, 0.4 / fit, (255, 255, 255), max(1, round(1 / fit)))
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
                if len(state.points) < 2 or (tag == "peak" and rep_no == 0):
                    print("어깨·팔꿈치를 표시하고, 최고점(m)은 반복 번호(1~5)를 선택하세요.")
                    continue
                points = {part: (state.points[i] if i < len(state.points) else None) for i, part in enumerate(PARTS)}
                row = build_row(args.session_id, index, info.timestamps[index], args.measurer, args.side, tag, rep_no,
                                points, info.width, info.height)
                save_row(args.out, row)
                print(f"Saved frame {index} ({tag}) to {args.out}")
    finally:
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
