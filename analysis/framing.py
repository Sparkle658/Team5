"""Conservative single-image framing checks, not a clinical examination.

COCO-17 detects ears and wrists, not ribs or fingertips. Clearance beyond the
wrist and below/around the shoulder is an anthropometric heuristic and is always
labelled as such. Thresholds need validation on actual side-view captures.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict
import json
from pathlib import Path
from typing import Literal

import numpy as np

from analysis.common import KEYPOINT_NAMES

Side = Literal["left", "right"]
Stage = Literal["down", "raised", "comfortable"]
GuidanceMode = Literal["basic", "directional"]
LIMITATIONS = [
    "ribs_and_fingertips_not_detected",
    "hand_and_torso_clearance_estimated",
    "side_view_not_verified",
    "motion_range_not_checked",
]


@dataclass(frozen=True)
class FramingConfig:
    version: str
    min_landmark_confidence: float
    boundary_margin_ratio: float
    hand_extension_forearm_ratio: float
    lower_rib_upper_arm_ratio: float
    torso_half_width_upper_arm_ratio: float
    min_upper_arm_height_ratio: float
    max_down_elevation_deg: float  # Previous clients only; comfortable has no angle gate.
    min_raised_elevation_deg: float  # Previous clients only; comfortable has no angle gate.
    max_image_bytes: int
    max_image_pixels: int
    max_image_edge: int
    inference_image_edge: int
    inference_timeout_seconds: float
    body_timeout_seconds: float
    directional_center_x_ratio: float
    directional_center_tolerance_ratio: float
    directional_max_width_ratio: float
    directional_max_height_ratio: float
    directional_min_height_ratio: float
    directional_small_upper_arm_ratio: float
    directional_small_forearm_ratio: float
    directional_small_ear_shoulder_ratio: float
    directional_min_segment_ratio: float
    directional_distance_confidence: float
    directional_min_arm_segment_ratio: float
    directional_max_arm_segment_ratio: float
    directional_min_head_arm_ratio: float
    directional_max_head_arm_ratio: float
    directional_approach_clearance_factor: float

    @classmethod
    def load(cls, path: Path | None = None) -> "FramingConfig":
        source = path or Path(__file__).resolve().parents[1] / "configs" / "capture_check.json"
        config = cls(**json.loads(source.read_text(encoding="utf-8")))
        values = asdict(config)
        if (not config.version or any(not np.isfinite(value) or value <= 0
                                     for key, value in values.items() if key != "version")
                or not 0 < config.min_landmark_confidence <= 1
                or not 0 < config.boundary_margin_ratio < 0.5
                or not 0 < config.max_down_elevation_deg < config.min_raised_elevation_deg < 90
                or not config.boundary_margin_ratio < config.directional_center_x_ratio - config.directional_center_tolerance_ratio
                    < config.directional_center_x_ratio + config.directional_center_tolerance_ratio < 1 - config.boundary_margin_ratio
                or not 0 < config.directional_max_width_ratio <= 1 - 2 * config.boundary_margin_ratio
                or not 0 < config.directional_min_height_ratio < config.directional_max_height_ratio <= 1 - 2 * config.boundary_margin_ratio
                or not config.min_landmark_confidence <= config.directional_distance_confidence <= 1
                or not 0 < config.directional_min_arm_segment_ratio < config.directional_max_arm_segment_ratio
                or not 0 < config.directional_min_head_arm_ratio < config.directional_max_head_arm_ratio
                or not 1 <= config.directional_approach_clearance_factor <= 1.25
                or any(config.directional_min_segment_ratio >= value or value >= .5 for value in (
                    config.directional_small_upper_arm_ratio, config.directional_small_forearm_ratio,
                    config.directional_small_ear_shoulder_ratio))):
            raise ValueError("Invalid capture framing configuration")
        return config


def framing_result(code: str, config: FramingConfig, *, guidance_mode: GuidanceMode = "basic",
                   clipped_edges: list[str] | None = None, framing_issue: str | None = None, **measurements) -> dict:
    return {
        "status": "ready" if code == "ready" else "adjust",
        "guidance_code": code,
        "guidance_mode": guidance_mode,
        "clipped_edges": clipped_edges or [],
        "framing_issue": framing_issue,
        "framing_version": config.version,
        "measurements": measurements,
        "limitations": list(LIMITATIONS) + (["distance_adjustment_from_image_scale", "direction_in_image_coordinates", "camera_center_projection_assumed"]
                                            if guidance_mode == "directional" else []),
    }


def _directional_correction(selected: np.ndarray, envelope: list, width: int, height: int,
                            upper_length: float, forearm_length: float, config: FramingConfig,
                            measurements: dict) -> dict | None:
    """Choose one camera-relative correction, never infer centimetres or body yaw.

    An envelope includes explicitly estimated hand/torso clearance. Its edges
    describe missing framing margin, not proof that anatomical fingertips/ribs
    were detected. Scale tests use several segments so one foreshortened limb
    cannot cause a request to approach the camera.
    """
    coordinates = np.asarray(envelope) / [width, height]
    low, high = coordinates.min(axis=0), coordinates.max(axis=0)
    margin = config.boundary_margin_ratio
    clipped = [edge for edge, outside in (
        ("left", low[0] < margin), ("right", high[0] > 1 - margin),
        ("top", low[1] < margin), ("bottom", high[1] > 1 - margin),
    ) if outside]
    span = high - low
    center = (low[0] + high[0]) / 2
    head_length = float(np.linalg.norm(selected[0, :2] - selected[1, :2]))
    lengths = np.array([upper_length, forearm_length, head_length]) / height
    measurements.update(
        frame_left_ratio=round(float(low[0]), 4), frame_right_ratio=round(float(high[0]), 4),
        frame_top_ratio=round(float(low[1]), 4), frame_bottom_ratio=round(float(high[1]), 4),
        frame_width_ratio=round(float(span[0]), 4), frame_height_ratio=round(float(span[1]), 4),
        frame_center_x_ratio=round(float(center), 4),
        upper_arm_height_ratio=round(float(lengths[0]), 4),
        forearm_height_ratio=round(float(lengths[1]), 4),
        ear_shoulder_height_ratio=round(float(lengths[2]), 4),
    )

    def result(code: str, issue: str | None):
        return framing_result(code, config, guidance_mode="directional", clipped_edges=clipped,
                              framing_issue=issue, **measurements)

    # Very short/collapsed landmarks cannot support a direction or scale estimate.
    if (lengths < config.directional_min_segment_ratio).any():
        return result("landmarks_uncertain", None)
    too_large = span[0] > config.directional_max_width_ratio or span[1] > config.directional_max_height_ratio
    # Horizontal movement cannot solve top/bottom clipping or an oversized frame.
    if too_large or "top" in clipped or "bottom" in clipped or {"left", "right"}.issubset(clipped):
        return result("move_farther", "frame_too_large" if too_large else "boundary_clearance")
    if "left" in clipped:
        return result("move_screen_right", "boundary_clearance")
    if "right" in clipped:
        return result("move_screen_left", "boundary_clearance")
    if center < config.directional_center_x_ratio - config.directional_center_tolerance_ratio:
        return result("move_screen_right", "off_center")
    if center > config.directional_center_x_ratio + config.directional_center_tolerance_ratio:
        return result("move_screen_left", "off_center")

    small_thresholds = np.array([config.directional_small_upper_arm_ratio,
                                 config.directional_small_forearm_ratio,
                                 config.directional_small_ear_shoulder_ratio])
    too_small = span[1] < config.directional_min_height_ratio and (lengths < small_thresholds).all()
    if too_small:
        plausible_ratios = (config.directional_min_arm_segment_ratio <= upper_length / forearm_length <= config.directional_max_arm_segment_ratio
                            and config.directional_min_head_arm_ratio <= head_length / upper_length <= config.directional_max_head_arm_ratio)
        if not plausible_ratios or selected[:, 2].min() < config.directional_distance_confidence:
            return result("landmarks_uncertain", None)
        # Approaching a fixed camera magnifies displacement from its optical
        # centre as well as body size. A small person near the top/bottom cannot
        # reach the target size without new clipping: asking to approach and
        # then retreat would oscillate. Principal point is conservatively
        # approximated by the image centre; request camera alignment instead.
        required_scale = min(config.directional_min_height_ratio / span[1],
                             float(np.min(small_thresholds / lengths))) * config.directional_approach_clearance_factor
        predicted_low = .5 + (low - .5) * required_scale
        predicted_high = .5 + (high - .5) * required_scale
        measurements.update(approach_scale_estimate=round(float(required_scale), 4),
                            predicted_top_ratio=round(float(predicted_low[1]), 4),
                            predicted_bottom_ratio=round(float(predicted_high[1]), 4))
        if predicted_low[1] < margin or predicted_high[1] > 1 - margin:
            return result("check_phone_height", "vertical_alignment")
        # Centre first if the same approach would introduce one-sided clipping.
        if predicted_low[0] < margin and predicted_high[0] <= 1 - margin:
            return result("move_screen_right", "off_center")
        if predicted_high[0] > 1 - margin and predicted_low[0] >= margin:
            return result("move_screen_left", "off_center")
        if predicted_low[0] < margin or predicted_high[0] > 1 - margin:
            return result("landmarks_uncertain", None)
        return result("move_closer", "frame_too_small")
    # Preserve uncertainty where one short segment, rather than uniform scale,
    # is the problem; do not convert the old geometry guard into a distance cue.
    if (upper_length < config.min_upper_arm_height_ratio * height
            or forearm_length < config.min_upper_arm_height_ratio * height / 2):
        return result("landmarks_uncertain", None)
    return None


def evaluate_framing(keypoints: np.ndarray | None, width: int, height: int, side: Side,
                     stage: Stage, config: FramingConfig, missing_reason: str | None = None,
                     guidance_mode: GuidanceMode = "basic") -> dict:
    """Check only the selected side; occlusion of the far arm is expected.

    ``arm_elevation_deg`` is a 2-D angle from image-down to the upper arm. The
    comfortable stage imposes no angle gate or raised-pose requirement. Legacy
    down/raised clients retain their original preparation semantics.
    Camera level, side-view alignment and true joint angle remain unverified.
    """
    if side not in ("left", "right") or stage not in ("down", "raised", "comfortable") or guidance_mode not in ("basic", "directional"):
        raise ValueError("Unknown framing side or stage")
    def result(code: str, **values):
        return framing_result(code, config, guidance_mode=guidance_mode, **values)

    if keypoints is None:
        code = missing_reason if missing_reason in ("person_missing", "multiple_people") else "landmarks_uncertain"
        return result(code)
    points = np.asarray(keypoints, dtype=float)
    if points.shape != (17, 3) or width <= 0 or height <= 0:
        return result("landmarks_uncertain")
    selected = points[[KEYPOINT_NAMES.index(f"{side}_{part}") for part in ("ear", "shoulder", "elbow", "wrist")]]
    if not np.isfinite(selected).all() or (selected[:, 2] < config.min_landmark_confidence).any():
        return result("landmarks_uncertain")

    ear, shoulder, elbow, wrist = selected[:, :2]
    upper_arm = elbow - shoulder
    upper_length = float(np.linalg.norm(upper_arm))
    forearm = wrist - elbow
    forearm_length = float(np.linalg.norm(forearm))
    if (guidance_mode == "basic" and (upper_length < config.min_upper_arm_height_ratio * height
            or forearm_length < config.min_upper_arm_height_ratio * height / 2)) or upper_length <= 0 or forearm_length <= 0:
        return result("landmarks_uncertain")
    elevation = float(np.degrees(np.arccos(np.clip(upper_arm[1] / upper_length, -1, 1))))
    measurements = {
        "arm_elevation_deg": round(elevation, 1),
        "min_landmark_confidence": round(float(selected[:, 2].min()), 3),
    }
    margin = np.array([width, height], dtype=float) * config.boundary_margin_ratio
    maximum = np.array([width, height], dtype=float) - margin

    def inside(locations) -> bool:
        coordinates = np.asarray(locations)
        return bool(((coordinates >= margin) & (coordinates <= maximum)).all())

    # The wrist must be inside with space for fingers beyond the wrist. An extra
    # radius also allows a bent wrist; a detected wrist is not a detected hand.
    inferred_hand = wrist + forearm * config.hand_extension_forearm_ratio
    hand_radius = forearm_length * config.hand_extension_forearm_ratio * 0.5
    hand_bounds = [inferred_hand - hand_radius, inferred_hand + hand_radius]
    arm_bounds = [shoulder, elbow, wrist, *hand_bounds]
    if guidance_mode == "basic" and not inside(arm_bounds):
        return result("arm_near_boundary", **measurements)
    inferred_bottom = shoulder + [0, upper_length * config.lower_rib_upper_arm_ratio]
    torso_half_width = upper_length * config.torso_half_width_upper_arm_ratio
    torso_bounds = [inferred_bottom - [torso_half_width, 0], inferred_bottom + [torso_half_width, 0]]
    body_bounds = [ear, shoulder, *torso_bounds]
    if guidance_mode == "directional":
        correction = _directional_correction(selected, arm_bounds + body_bounds, width, height,
                                             upper_length, forearm_length, config, measurements)
        if correction is not None:
            return correction
    elif not inside(body_bounds):
        return result("body_near_boundary", **measurements)
    if stage == "down" and elevation > config.max_down_elevation_deg + 1e-6:
        return result("lower_arm", **measurements)
    if stage == "raised" and elevation < config.min_raised_elevation_deg - 1e-6:
        return result("raise_arm", **measurements)
    return result("ready", **measurements)
