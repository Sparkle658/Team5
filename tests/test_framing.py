"""Synthetic geometry tests. Actual-patient model accuracy still needs validation."""
import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis.framing import FramingConfig, evaluate_framing


@pytest.fixture
def config():
    return FramingConfig.load()


def side_pose(angle=0, side="right"):
    points = np.zeros((17, 3))
    shoulder = np.array([300., 250.])
    direction = np.array([np.sin(np.radians(angle)), np.cos(np.radians(angle))])
    for part, xy in {
        "ear": [300, 170], "shoulder": shoulder,
        "elbow": shoulder + direction * 120, "wrist": shoulder + direction * 230,
    }.items():
        points[KEYPOINT_NAMES.index(f"{side}_{part}")] = [*xy, .9]
    return points


@pytest.mark.parametrize("side", ["left", "right"])
def test_normal_side_view_accepts_occluded_opposite_arm(config, side):
    result = evaluate_framing(side_pose(side=side), 800, 800, side, "down", config)
    assert result["status"] == "ready"
    assert "ribs_and_fingertips_not_detected" in result["limitations"]
    assert "hand_and_torso_clearance_estimated" in result["limitations"]


@pytest.mark.parametrize("angle", [35, 50, 89, 110])
def test_raise_stage_does_not_require_ninety_degrees(config, angle):
    result = evaluate_framing(side_pose(angle), 800, 800, "right", "raised", config)
    assert result["status"] == "ready"
    assert result["measurements"]["arm_elevation_deg"] == angle


def test_stage_must_match_arm_direction(config):
    assert evaluate_framing(side_pose(50), 800, 800, "right", "down", config)["guidance_code"] == "lower_arm"
    assert evaluate_framing(side_pose(20), 800, 800, "right", "raised", config)["guidance_code"] == "raise_arm"


@pytest.mark.parametrize("angle", [0, 5, 15, 30, 34, 45, 90, 135, 170])
def test_comfortable_preflight_never_requires_minimum_or_target_elevation(config, angle):
    points = side_pose(angle)
    points[:, 1] += 150  # Keep the whole observed arm and estimated hand inside.
    result = evaluate_framing(points, 800, 800, "right", "comfortable", config)
    assert result["status"] == "ready"
    assert result["measurements"]["arm_elevation_deg"] == angle
    assert "motion_range_not_checked" in result["limitations"]


def test_comfortable_stage_still_rejects_missing_arm_and_frame_boundary(config):
    uncertain = side_pose(0)
    uncertain[KEYPOINT_NAMES.index("right_wrist"), 2] = .1
    assert evaluate_framing(uncertain, 800, 800, "right", "comfortable", config)["status"] == "adjust"
    cropped = side_pose(15)
    cropped[:, 0] += 400
    assert evaluate_framing(cropped, 800, 800, "right", "comfortable", config)["guidance_code"] == "arm_near_boundary"


@pytest.mark.parametrize("part", ["ear", "shoulder", "elbow", "wrist"])
@pytest.mark.parametrize("confidence", [.49, float("nan")])
def test_selected_landmark_uncertainty_never_ready(config, part, confidence):
    points = side_pose()
    points[KEYPOINT_NAMES.index(f"right_{part}"), 2] = confidence
    assert evaluate_framing(points, 800, 800, "right", "down", config)["guidance_code"] == "landmarks_uncertain"


def test_wrist_inside_but_hand_clearance_insufficient(config):
    points = side_pose(90)
    points[:, 0] += 220  # Wrist=750 (inside 760), estimated fingertips would be cropped.
    assert evaluate_framing(points, 800, 800, "right", "raised", config)["guidance_code"] == "arm_near_boundary"


def test_torso_estimate_and_ear_must_have_clearance(config):
    points = side_pose(90)
    points[:, 1] += 390  # Shoulder=640; lower-rib estimate=802.
    assert evaluate_framing(points, 800, 800, "right", "raised", config)["guidance_code"] == "body_near_boundary"
    points = side_pose()
    points[KEYPOINT_NAMES.index("right_ear"), 1] = 10
    assert evaluate_framing(points, 800, 800, "right", "down", config)["guidance_code"] == "body_near_boundary"


@pytest.mark.parametrize("reason,expected", [("person_missing", "person_missing"), ("multiple_people", "multiple_people"),
                                            ("invalid_person_box", "landmarks_uncertain"), (None, "landmarks_uncertain")])
def test_missing_or_ambiguous_person_never_ready(config, reason, expected):
    assert evaluate_framing(None, 800, 800, "right", "down", config, reason)["guidance_code"] == expected


def test_tiny_or_invalid_geometry_is_uncertain(config):
    assert evaluate_framing(np.ones((17, 3)), 800, 800, "right", "down", config)["status"] == "adjust"
    assert evaluate_framing(np.ones((16, 3)), 800, 800, "right", "down", config)["status"] == "adjust"


def directional_pose(*, side="right", angle=0, scale=1, center_x=.5, shoulder_y=300):
    points = side_pose(angle, side)
    indices = [KEYPOINT_NAMES.index(f"{side}_{part}") for part in ("ear", "shoulder", "elbow", "wrist")]
    points[indices, :2] = (points[indices, :2] - [300, 250]) * scale + [center_x * 800, shoulder_y]
    return points


def directional(points, config, side="right"):
    return evaluate_framing(points, 800, 800, side, "comfortable", config, guidance_mode="directional")


@pytest.mark.parametrize("side", ["left", "right"])
def test_directional_centered_resting_arm_never_needs_minimum_elevation(config, side):
    result = directional(directional_pose(side=side), config, side)
    assert result["guidance_code"] == "ready"
    assert result["guidance_mode"] == "directional"
    assert result["clipped_edges"] == []
    assert result["framing_issue"] is None
    assert result["measurements"]["arm_elevation_deg"] == 0


@pytest.mark.parametrize("side", ["left", "right"])
@pytest.mark.parametrize("center,edge,code", [(.1, "left", "move_screen_right"), (.9, "right", "move_screen_left")])
def test_horizontal_clipping_identifies_edge_and_uses_translation_before_distance(config, side, center, edge, code):
    result = directional(directional_pose(side=side, center_x=center), config, side)
    assert result["guidance_code"] == code
    assert result["clipped_edges"] == [edge]
    assert result["framing_issue"] == "boundary_clearance"
    assert result["status"] == "adjust"


@pytest.mark.parametrize("center,code", [(.3, "move_screen_right"), (.7, "move_screen_left")])
def test_horizontal_centering_without_clipping(config, center, code):
    result = directional(directional_pose(center_x=center), config)
    assert result["guidance_code"] == code
    assert result["clipped_edges"] == []
    assert result["framing_issue"] == "off_center"


@pytest.mark.parametrize("shoulder_y,edge", [(100, "top"), (550, "bottom")])
def test_top_bottom_clipping_are_reported_as_single_distance_adjustment(config, shoulder_y, edge):
    result = directional(directional_pose(shoulder_y=shoulder_y), config)
    assert result["guidance_code"] == "move_farther"
    assert result["clipped_edges"] == [edge]
    assert result["framing_issue"] == "boundary_clearance"


def test_multiple_edges_are_returned_but_only_one_action_is_selected(config):
    result = directional(directional_pose(center_x=.1, shoulder_y=100), config)
    assert result["clipped_edges"] == ["left", "top"]
    assert result["guidance_code"] == "move_farther"
    result = directional(directional_pose(angle=90, scale=2.2, center_x=.35, shoulder_y=250), config)
    assert result["guidance_code"] == "move_farther"
    assert result["framing_issue"] == "frame_too_large"


def test_too_large_centered_body_requests_distance_not_conflicting_horizontal_move(config):
    result = directional(directional_pose(scale=1.9, shoulder_y=200), config)
    assert result["guidance_code"] == "move_farther"
    assert result["framing_issue"] == "frame_too_large"


@pytest.mark.parametrize("side", ["left", "right"])
def test_only_uniform_small_confident_geometry_requests_approach(config, side):
    result = directional(directional_pose(scale=.5, side=side), config, side)
    assert result["guidance_code"] == "move_closer"
    assert result["framing_issue"] == "frame_too_small"
    assert result["clipped_edges"] == []
    assert result["measurements"]["frame_height_ratio"] < config.directional_min_height_ratio


def test_offset_small_body_is_centered_before_approach(config):
    result = directional(directional_pose(scale=.5, center_x=.25), config)
    assert result["guidance_code"] == "move_screen_right"
    assert result["framing_issue"] == "off_center"


def test_one_foreshortened_segment_does_not_mean_far_away(config):
    points = directional_pose()
    shoulder = points[KEYPOINT_NAMES.index("right_shoulder"), :2]
    points[KEYPOINT_NAMES.index("right_elbow"), :2] = shoulder + [0, 25]
    result = directional(points, config)
    assert result["guidance_code"] == "landmarks_uncertain"
    assert result["guidance_code"] != "move_closer"


@pytest.mark.parametrize("confidence", [.1, .55])
def test_low_confidence_does_not_emit_approach_or_ready(config, confidence):
    points = directional_pose(scale=.5)
    points[KEYPOINT_NAMES.index("right_wrist"), 2] = confidence
    assert directional(points, config)["guidance_code"] == "landmarks_uncertain"


def test_implausible_small_segment_ratio_is_not_distance_evidence(config):
    points = directional_pose(scale=.5)
    points[KEYPOINT_NAMES.index("right_wrist"), 1] = points[KEYPOINT_NAMES.index("right_elbow"), 1] + 20
    assert directional(points, config)["guidance_code"] == "landmarks_uncertain"


def test_tiny_collapsed_pose_is_not_approach_guidance(config):
    assert directional(directional_pose(scale=.05), config)["guidance_code"] == "landmarks_uncertain"


@pytest.mark.parametrize("reason", ["person_missing", "multiple_people"])
def test_absent_or_ambiguous_person_has_no_direction_guess(config, reason):
    result = evaluate_framing(None, 800, 800, "right", "comfortable", config, reason, guidance_mode="directional")
    assert result["guidance_code"] == reason
    assert result["guidance_mode"] == "directional"
    assert result["clipped_edges"] == []


def test_default_basic_does_not_change_legacy_position_policy(config):
    points = directional_pose(center_x=.1)
    old = evaluate_framing(points, 800, 800, "right", "comfortable", config)
    new = directional(points, config)
    assert old["guidance_mode"] == "basic"
    assert old["guidance_code"] == "body_near_boundary"
    assert new["guidance_code"] == "move_screen_right"
    small = directional_pose(scale=.5)
    assert evaluate_framing(small, 800, 800, "right", "comfortable", config)["status"] == "ready"
    assert directional(small, config)["guidance_code"] == "move_closer"


def test_invalid_directional_config_is_rejected(tmp_path):
    import json
    from dataclasses import asdict
    values = asdict(FramingConfig.load())
    for key, value in [("directional_max_width_ratio", 1.1), ("directional_min_height_ratio", .9),
                       ("directional_distance_confidence", .1), ("directional_center_tolerance_ratio", .5)]:
        path = tmp_path / "capture.json"
        path.write_text(json.dumps({**values, key: value}))
        with pytest.raises(ValueError):
            FramingConfig.load(path)


def test_horizontal_mirror_changes_screen_action_not_anatomical_side(config):
    points = directional_pose(center_x=.1)
    mirrored = points.copy()
    mirrored[:, 0] = 800 - mirrored[:, 0]
    assert directional(points, config)["guidance_code"] == "move_screen_right"
    assert directional(mirrored, config)["guidance_code"] == "move_screen_left"


def test_one_short_head_segment_cannot_trigger_distance_correction(config):
    points = directional_pose(scale=.5)
    points[KEYPOINT_NAMES.index("right_ear"), 1] = points[KEYPOINT_NAMES.index("right_shoulder"), 1] - 13
    result = directional(points, config)
    assert result["guidance_code"] == "landmarks_uncertain"


def portrait_pose(*, width=576, height=1024, side="right", angle=0, scale=1,
                  center_x=.5, shoulder_y=.32):
    """Actual 9:16 upload geometry; each measured arm faces its camera-side direction."""
    points = np.zeros((17, 3))
    shoulder = np.array([width * center_x, height * shoulder_y])
    horizontal = 1 if side == "right" else -1
    direction = np.array([horizontal * np.sin(np.radians(angle)), np.cos(np.radians(angle))])
    for part, xy in {
        "ear": shoulder - [0, height * .08 * scale], "shoulder": shoulder,
        "elbow": shoulder + direction * height * .14 * scale,
        "wrist": shoulder + direction * height * (.14 + .13) * scale,
    }.items():
        points[KEYPOINT_NAMES.index(f"{side}_{part}")] = [*xy, .9]
    return points


def portrait_result(config, *, width=576, height=1024, side="right", **pose):
    points = portrait_pose(width=width, height=height, side=side, **pose)
    return evaluate_framing(points, width, height, side, "comfortable", config, guidance_mode="directional")


@pytest.mark.parametrize("side", ["left", "right"])
@pytest.mark.parametrize("angle", [0, 5, 15, 30, 34, 35])
def test_real_portrait_resting_and_low_elevation_are_ready_without_angle_gate(config, side, angle):
    result = portrait_result(config, side=side, angle=angle)
    assert result["status"] == "ready"
    assert result["guidance_code"] == "ready"
    assert result["measurements"]["arm_elevation_deg"] == angle
    assert result["clipped_edges"] == []


@pytest.mark.parametrize("side", ["left", "right"])
@pytest.mark.parametrize("pose,code,edges", [
    ({"center_x": .1}, "move_screen_right", ["left"]),
    ({"center_x": .9}, "move_screen_left", ["right"]),
    ({"center_x": .3}, "move_screen_right", []),
    ({"center_x": .7}, "move_screen_left", []),
    ({"shoulder_y": .1}, "move_farther", ["top"]),
    ({"shoulder_y": .7}, "move_farther", ["bottom"]),
    ({"scale": .5}, "move_closer", []),
    ({"scale": 2, "shoulder_y": .22}, "move_farther", []),
])
def test_portrait_position_size_and_clipping_corrections(config, side, pose, code, edges):
    result = portrait_result(config, side=side, **pose)
    assert result["guidance_code"] == code
    assert result["status"] == "adjust"
    assert result["clipped_edges"] == edges


@pytest.mark.parametrize("side", ["left", "right"])
@pytest.mark.parametrize("pose", [
    {"angle": 0}, {"angle": 15}, {"angle": 30},
    {"center_x": .1}, {"center_x": .9}, {"center_x": .3}, {"center_x": .7},
    {"shoulder_y": .1}, {"shoulder_y": .7}, {"scale": .5}, {"scale": 2, "shoulder_y": .22},
])
def test_portrait_same_normalized_geometry_is_resolution_invariant(config, side, pose):
    original = portrait_result(config, side=side, **pose)
    for width, height in [(288, 512), (720, 1280), (1080, 1920)]:
        resized = portrait_result(config, width=width, height=height, side=side, **pose)
        for key in ("status", "guidance_code", "clipped_edges", "framing_issue"):
            assert resized[key] == original[key], (width, height, key, resized, original)
        # Response measurements are rounded to four decimals; tie-rounding of
        # equivalent floating point coordinates may differ by one final digit.
        assert resized["measurements"] == pytest.approx(original["measurements"], abs=.00010001)


def top_small_pose(*, width=800, height=800, side="right"):
    """Regression: confident small person high in frame cannot approach safely."""
    points = np.zeros((17, 3))
    for part, xy in {"ear": [400, 60], "shoulder": [400, 100],
                     "elbow": [400, 160], "wrist": [400, 215]}.items():
        points[KEYPOINT_NAMES.index(f"{side}_{part}")] = [xy[0] * width / 800, xy[1] * height / 800, .9]
    return points


def test_small_person_high_in_frame_requests_height_instead_of_distance_oscillation(config):
    points = top_small_pose()
    result = directional(points, config)
    assert result["clipped_edges"] == []
    assert result["guidance_code"] == "check_phone_height"
    assert result["framing_issue"] == "vertical_alignment"
    assert result["measurements"]["predicted_top_ratio"] < config.boundary_margin_ratio
    # The previously suggested approach would introduce top clipping.
    approached = points.copy()
    indices = [KEYPOINT_NAMES.index(f"right_{part}") for part in ("ear", "shoulder", "elbow", "wrist")]
    approached[indices, :2] = (points[indices, :2] - [400, 400]) * 1.1 + [400, 400]
    assert directional(approached, config)["clipped_edges"] == ["top"]
    # Existing clients retain their framing-only contract.
    assert evaluate_framing(points, 800, 800, "right", "comfortable", config)["guidance_code"] == "ready"


@pytest.mark.parametrize("width,height", [(800, 800), (576, 1024), (1080, 1920)])
@pytest.mark.parametrize("side", ["left", "right"])
def test_bottom_counterpart_also_requests_height_adjustment(config, width, height, side):
    points = top_small_pose(width=width, height=height, side=side)
    top = evaluate_framing(points, width, height, side, "comfortable", config, guidance_mode="directional")
    # Reflect the framing envelope's centre vertically, keeping anatomy upright.
    low = 60 / 800
    high = (215 + 55 * config.hand_extension_forearm_ratio * 1.5) / 800
    points[:, 1] += (1 - low - high) * height
    bottom = evaluate_framing(points, width, height, side, "comfortable", config, guidance_mode="directional")
    assert top["guidance_code"] == bottom["guidance_code"] == "check_phone_height"
    assert top["clipped_edges"] == bottom["clipped_edges"] == []
    assert bottom["framing_issue"] == "vertical_alignment"
    assert bottom["measurements"]["predicted_bottom_ratio"] > 1 - config.boundary_margin_ratio


@pytest.mark.parametrize("side", ["left", "right"])
def test_portrait_small_person_near_vertical_center_can_still_approach(config, side):
    result = portrait_result(config, side=side, scale=.5, shoulder_y=.45)
    assert result["guidance_code"] == "move_closer"
    assert result["framing_issue"] == "frame_too_small"
    assert result["measurements"]["predicted_top_ratio"] >= config.boundary_margin_ratio
    assert result["measurements"]["predicted_bottom_ratio"] <= 1 - config.boundary_margin_ratio
