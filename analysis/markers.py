"""Explicit opt-in tracking of two thorax surface markers, never anatomical vertebrae."""
from __future__ import annotations

import argparse
from pathlib import Path
from xml.sax.saxutils import escape

import cv2
import numpy as np

from analysis.common import KEYPOINT_NAMES

DICTIONARY_NAME = "DICT_4X4_50"
UPPER_ID = 0
LOWER_ID = 1


def _point(keypoints, side: str, part: str, width: int, height: int):
    if keypoints is None or np.asarray(keypoints).shape != (17, 3):
        return None
    value = np.asarray(keypoints[KEYPOINT_NAMES.index(f"{side}_{part}")], dtype=float)
    if not np.isfinite(value).all() or value[2] < 0.3:
        return None
    if not (0 <= value[0] < width and 0 <= value[1] < height):
        return None
    return value[:2]


def validate_pair(corners, ids, keypoints, side: str, width: int, height: int, person_box=None) -> dict:
    """Reject pairs not plausibly attached below the selected person's shoulder.

    This is an engineering association check, not proof of anatomical placement.
    All checks use visible upper-body joints; no lower-body coordinates are read.
    """
    result = {"status": "unavailable", "reason": None, "upper": None, "lower": None,
              "upper_corners": None, "lower_corners": None, "separation_px": None,
              "upward": None, "detected_ids": [] if ids is None else np.asarray(ids).reshape(-1).astype(int).tolist()}

    def reject(reason):
        result["reason"] = reason
        return result

    ids_list = result["detected_ids"]
    if any(ids_list.count(marker_id) > 1 for marker_id in (UPPER_ID, LOWER_ID)):
        return reject("marker_duplicate_id")
    if not all(marker_id in ids_list for marker_id in (UPPER_ID, LOWER_ID)):
        return reject("marker_pair_missing")
    edges = []
    for name, marker_id in (("upper", UPPER_ID), ("lower", LOWER_ID)):
        polygon = np.asarray(corners[ids_list.index(marker_id)], dtype=float).reshape(-1, 2)
        if polygon.shape != (4, 2) or not np.isfinite(polygon).all():
            return reject("marker_invalid_corners")
        result[f"{name}_corners"] = polygon.tolist()
        result[name] = polygon.mean(axis=0).tolist()
        if np.any(polygon < 0) or np.any(polygon[:, 0] >= width) or np.any(polygon[:, 1] >= height):
            return reject("marker_outside_frame")
        lengths = np.linalg.norm(np.roll(polygon, -1, axis=0) - polygon, axis=1)
        if lengths.min() < 4 or lengths.max() / lengths.min() > 3:
            return reject("marker_degenerate_or_oblique")
        if not cv2.isContourConvex(polygon.astype(np.float32)):
            return reject("marker_degenerate_or_oblique")
        edges.append(float(np.mean(lengths)))
    upper, lower = np.asarray(result["upper"]), np.asarray(result["lower"])
    separation = float(np.linalg.norm(upper - lower))
    result["separation_px"] = separation
    if separation < max(12.0, 1.5 * max(edges)):
        return reject("marker_pair_degenerate")
    if upper[1] >= lower[1]:
        return reject("marker_pair_reversed")
    if abs(upper[0] - lower[0]) > 2.0 * (lower[1] - upper[1]):
        return reject("marker_axis_implausible")
    if max(edges) / min(edges) > 2.0:
        return reject("marker_pair_scale_mismatch")
    shoulder = _point(keypoints, side, "shoulder", width, height)
    if shoulder is None:
        return reject("marker_person_reference_missing")
    # Use the upper arm as the primary local scale; fallbacks remain upper-body only.
    elbow = _point(keypoints, side, "elbow", width, height)
    ear = _point(keypoints, side, "ear", width, height)
    opposite = _point(keypoints, "left" if side == "right" else "right", "shoulder", width, height)
    scale = None
    for point, factor in ((elbow, 1.0), (ear, 1.8), (opposite, 1.4)):
        if point is not None and np.linalg.norm(point - shoulder) >= 12:
            scale = float(np.linalg.norm(point - shoulder)) * factor
            break
    if scale is None:
        return reject("marker_person_scale_missing")
    if not (0.2 * scale <= separation <= 1.8 * scale):
        return reject("marker_separation_implausible")
    # Both markers must lie on the selected side's chest/rib region, not a wall/arm.
    if (upper[1] < shoulder[1] - 0.15 * scale or upper[1] > shoulder[1] + 0.9 * scale
            or lower[1] > shoulder[1] + 2.0 * scale
            or np.linalg.norm(upper - shoulder) > 1.1 * scale
            or abs(lower[0] - shoulder[0]) > 1.2 * scale):
        return reject("marker_outside_selected_thorax_region")
    if person_box is not None:
        box = np.asarray(person_box, dtype=float).reshape(-1)
        if len(box) < 4 or not np.isfinite(box[:4]).all():
            return reject("marker_person_box_invalid")
        all_corners = np.concatenate([result["upper_corners"], result["lower_corners"]])
        if (np.any(all_corners[:, 0] < box[0]) or np.any(all_corners[:, 0] > box[2])
                or np.any(all_corners[:, 1] < box[1]) or np.any(all_corners[:, 1] > box[3])):
            return reject("marker_outside_selected_person")
    result.update(status="available", upward=((upper - lower) / separation).tolist())
    return result


class ThoraxMarkerTracker:
    """Each frame stands alone: missing markers never reuse an older reference."""
    def __init__(self, side: str) -> None:
        self.side = side
        if not hasattr(cv2, "aruco"):
            raise RuntimeError("ArUco 표식 분석에는 opencv-contrib-python이 필요합니다.")
        dictionary = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
        self.detector = cv2.aruco.ArucoDetector(dictionary, cv2.aruco.DetectorParameters())

    def __call__(self, frame, keypoints, person_box=None) -> dict:
        corners, ids, _ = self.detector.detectMarkers(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
        height, width = frame.shape[:2]
        return validate_pair(corners, ids, keypoints, self.side, width, height, person_box)


def write_marker_sheet(output: Path) -> None:
    """Print at 100%: each marker's black outer square is exactly 40 mm."""
    if not hasattr(cv2, "aruco"):
        raise RuntimeError("표식 생성에는 opencv-contrib-python이 필요합니다.")
    dictionary = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="190mm" viewBox="0 0 210 190">',
             '<rect width="210" height="190" fill="white"/>',
             '<g font-family="sans-serif" fill="black">',
             '<text x="15" y="15" font-size="5">Thorax surface reference — DICT_4X4_50</text>',
             '<text x="15" y="24" font-size="3.5">Print at 100% / actual size. Do not fit to page.</text>']
    for marker_id, x, label in ((UPPER_ID, 30, "ID 0 — UPPER chest"), (LOWER_ID, 125, "ID 1 — LOWER ribs")):
        cells = cv2.aruco.generateImageMarker(dictionary, marker_id, 6)
        # Ten millimetres of white quiet area on every side of the black square.
        parts.append(f'<rect x="{x - 10}" y="35" width="60" height="60" fill="white"/>')
        for row in range(6):
            for column in range(6):
                if int(cells[row, column]) == 0:
                    parts.append(f'<rect x="{x + column * 40 / 6:.6f}" y="{45 + row * 40 / 6:.6f}" width="{40 / 6:.6f}" height="{40 / 6:.6f}" fill="black"/>')
        parts.append(f'<text x="{x - 5}" y="103" font-size="3.5">{escape(label)}</text>')
    instructions = [
        "Check with a ruler: each black square is 40 mm wide.",
        "Keep the entire 10 mm white margin when cutting.",
        "Place both flat on the camera-facing side of a fitted shirt:",
        "ID 0 below the armpit on the upper chest; ID 1 on the lower ribs.",
        "Keep ID 0 above ID 1 and both visible throughout arm raising.",
        "Stand still for the first 3 seconds. Do not move the camera.",
        "Surface-line proxy only: NOT C7, spinal curvature or a clinical angle.",
    ]
    for index, line in enumerate(instructions):
        parts.append(f'<text x="15" y="{118 + index * 8}" font-size="3.2">{escape(line)}</text>')
    parts.extend(["</g>", "</svg>"])
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text("\n".join(parts), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="실제 크기 인쇄용 상체 표식 SVG 생성")
    parser.add_argument("--output", type=Path, default=Path("data/thorax-markers.svg"))
    args = parser.parse_args()
    write_marker_sheet(args.output)
    print(args.output)


if __name__ == "__main__":
    main()
