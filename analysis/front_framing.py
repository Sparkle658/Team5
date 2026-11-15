"""Front-view capture clearance only; does not certify rotation or elbow posture."""
import numpy as np

from analysis.common import KEYPOINT_NAMES
from analysis.framing import FramingConfig, framing_result


def evaluate_front_framing(keypoints, width, height, side, stage, config: FramingConfig,
                           missing_reason=None, guidance_mode="directional"):
    measurements = {}

    def result(code, edges=None, issue=None):
        value = framing_result(code, config, guidance_mode=guidance_mode,
                               clipped_edges=edges, framing_issue=issue, **measurements)
        value["framing_version"] = "front-framing-v1"
        value["limitations"] = ["frontal_alignment_not_verified", "true_elbow_angle_not_verified",
                                "motion_range_not_checked", "hand_and_motion_clearance_estimated"]
        return value

    if keypoints is None:
        return result(missing_reason if missing_reason in ("person_missing", "multiple_people") else "landmarks_uncertain")
    points = np.asarray(keypoints, dtype=float)
    if points.shape != (17, 3) or width <= 0 or height <= 0:
        return result("landmarks_uncertain")
    names = ["nose", *[f"{s}_{part}" for s in ("left", "right") for part in ("shoulder", "elbow", "wrist", "hip")]]
    selected = points[[KEYPOINT_NAMES.index(name) for name in names]]
    if not np.isfinite(selected).all() or (selected[:, 2] < config.min_landmark_confidence).any():
        return result("landmarks_uncertain")
    xy = dict(zip(names, selected[:, :2]))
    other = "left" if side == "right" else "right"
    shoulder, elbow = xy[f"{side}_shoulder"], xy[f"{side}_elbow"]
    upper = float(np.linalg.norm(elbow - shoulder))
    # The tested forearm can point towards the lens and have zero projected length.
    forearm = float(np.linalg.norm(xy[f"{other}_wrist"] - xy[f"{other}_elbow"]))
    shoulder_width = abs(xy["left_shoulder"][0] - xy["right_shoulder"][0])
    if min(upper, forearm, shoulder_width) < config.directional_min_segment_ratio * height:
        return result("landmarks_uncertain")
    measurements["min_landmark_confidence"] = round(float(selected[:, 2].min()), 3)
    envelope = list(xy.values())
    # Reserve head and hand clearance; this is an image-space heuristic, not ROM.
    envelope.append(xy["nose"] - [0, upper * .5])
    for s in ("left", "right"):
        envelope.extend([xy[f"{s}_wrist"] - forearm * .2, xy[f"{s}_wrist"] + forearm * .2])
    direction = 1 if shoulder[0] > xy[f"{other}_shoulder"][0] else -1
    if stage == "external_rotation":
        envelope.append(elbow + [direction * forearm * 1.3, 0])
    else:
        radius = upper + forearm * 1.3
        envelope.extend([shoulder + [direction * radius, 0], shoulder - [0, radius]])
    bounds = np.asarray(envelope) / [width, height]
    low, high = bounds.min(axis=0), bounds.max(axis=0)
    margin = config.boundary_margin_ratio
    edges = [edge for edge, clipped in (("left", low[0] < margin), ("right", high[0] > 1-margin),
                                        ("top", low[1] < margin), ("bottom", high[1] > 1-margin)) if clipped]
    span = high - low
    measurements.update(frame_width_ratio=float(span[0]), frame_height_ratio=float(span[1]))
    if span[0] > 1-2*margin or span[1] > 1-2*margin or "top" in edges or "bottom" in edges:
        return result("move_farther", edges, "boundary_clearance" if edges else "frame_too_large")
    if "left" in edges:
        return result("move_screen_right", edges, "boundary_clearance")
    if "right" in edges:
        return result("move_screen_left", edges, "boundary_clearance")
    center = (low[0] + high[0]) / 2
    if center < .5 - config.directional_center_tolerance_ratio:
        return result("move_screen_right", issue="off_center")
    if center > .5 + config.directional_center_tolerance_ratio:
        return result("move_screen_left", issue="off_center")
    if span[1] < .3 and upper / height < .08 and forearm / height < .08:
        scale = .3 / span[1]
        if ((.5 + (low-.5)*scale) < margin).any() or ((.5 + (high-.5)*scale) > 1-margin).any():
            return result("check_phone_height", issue="vertical_alignment")
        return result("move_closer", issue="frame_too_small")
    return result("ready")
