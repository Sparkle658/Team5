"""Projection geometry and observed-cycle contracts, not clinical validation."""
import csv
import json
import math
from types import SimpleNamespace

import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis import external_rotation as er
from analysis.pipeline import analyze_video
from analysis.protocols import EXTERNAL_ROTATION_PROTOCOL, resolve_protocol
from analysis.video_frames import VideoInfo


def points(angle=45, side="right", mirrored=False):
    kp = np.zeros((17, 3), dtype=float)
    # A frontal, unmirrored view: patient's right shoulder is screen-left.
    coordinates = {
        "right_shoulder": (240, 150), "left_shoulder": (400, 150),
        "right_elbow": (240, 290), "left_elbow": (400, 290),
        "right_wrist": (240, 390), "left_wrist": (400, 390),
    }
    x, _ = coordinates[f"{side}_elbow"]
    direction = -1 if side == "right" else 1
    coordinates[f"{side}_wrist"] = (x + direction * 100 * math.sin(math.radians(angle)), 290)
    for name, (x, y) in coordinates.items():
        kp[KEYPOINT_NAMES.index(name)] = (640 - x if mirrored else x, y, .95)
    return kp


def sample_rows(angles, dt=.05):
    rows = []
    for i, angle in enumerate(angles):
        rows.append({"frame": i, "time_s": i * dt, "duration_s": dt,
                     "raw": {er.METRIC: angle}, "reasons": {er.METRIC: [] if angle is not None else ["right_wrist_missing_or_occluded"]}})
    er.add_time_series(rows)
    return rows


def cycles(peaks=(50, 60, 70), start=0):
    angles = [float(start)] * 14
    for peak in peaks:
        angles += list(np.linspace(start, peak, 41)) + [float(peak)] * 10
        angles += list(np.linspace(peak, start, 41)) + [float(start)] * 14
    return sample_rows(angles)


@pytest.mark.parametrize("side", ["left", "right"])
@pytest.mark.parametrize("mirrored", [False, True])
@pytest.mark.parametrize("angle", [-20, 0, 30, 59.1, 80])
def test_signed_projection_is_not_elbow_angle_and_is_mirror_invariant(side, mirrored, angle):
    result = er.calculate_external_rotation(points(angle, side, mirrored), side, 640, 720)
    assert result["angle_deg"] == pytest.approx(angle)
    assert result["reasons"] == []
    assert result["reference_length_px"] == 100


def test_ratio_outside_domain_is_missing_not_clipped():
    kp = points()
    kp[KEYPOINT_NAMES.index("right_wrist"), 0] = 130
    result = er.calculate_external_rotation(kp, "right", 640, 720)
    assert result["projection_ratio"] == pytest.approx(1.1)
    assert result["angle_deg"] is None
    assert "external_rotation_projection_out_of_domain" in result["reasons"]


@pytest.mark.parametrize("joint", ["left_wrist", "left_elbow", "left_shoulder", "right_wrist", "right_elbow", "right_shoulder"])
def test_all_six_required_landmarks_are_needed(joint):
    kp = points()
    kp[KEYPOINT_NAMES.index(joint), 2] = .1
    result = er.calculate_external_rotation(kp, "right", 640, 720)
    assert result["angle_deg"] is None
    assert f"{joint}_missing_or_occluded" in result["reasons"]


@pytest.mark.parametrize("joint,coordinate,reason", [
    ("left_wrist", (450, 390), "external_rotation_reference_arm_not_hanging"),
    ("left_elbow", (450, 290), "external_rotation_reference_arm_not_hanging"),
    ("right_wrist", (180, 330), "external_rotation_forearm_not_horizontal"),
    ("right_elbow", (290, 290), "external_rotation_projection_out_of_domain"),
    ("left_shoulder", (400, 200), "external_rotation_shoulders_or_camera_tilted"),
])
def test_compensated_geometry_keeps_reason_and_no_angle(joint, coordinate, reason):
    kp = points()
    kp[KEYPOINT_NAMES.index(joint), :2] = coordinate
    result = er.calculate_external_rotation(kp, "right", 640, 720)
    assert result["angle_deg"] is None
    assert reason in result["reasons"]


def test_peak_mean_uses_completed_repetitions_not_global_max_or_median():
    rows = cycles((30, 40, 80))
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(50)
    assert result["summary_method"] == "mean_of_completed_repetition_peaks"
    assert result["research_reference"]["threshold_comparison"] == "below"
    assert result["research_reference"]["diagnostic_classification"] is None
    assert set(result["metrics"]) == {er.METRIC}


def test_small_slow_rotation_is_counted_without_absolute_diagnostic_gate():
    rows = cycles((20, 20, 20))
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(20)


def test_initial_internal_rotation_is_not_zeroed():
    rows = cycles((30, 30, 30), start=-15)
    result = er.summarize(rows, len(rows) * .05)
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(30)
    assert result["metrics"][er.METRIC]["baseline"] == pytest.approx(-15)
    assert result["baseline_reference"]["zero_corrected"] is False


def test_partial_motion_retained_but_not_in_peak_mean():
    rows = cycles((30, 30, 30))
    angles = [r["raw"][er.METRIC] for r in rows] + list(np.linspace(0, 80, 41)) + [80.] * 10
    rows = sample_rows(angles)
    result = er.summarize(rows, len(rows) * .05)
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(30)
    assert result["global_peak"]["value"] == pytest.approx(80)
    assert not result["global_peak"]["in_completed_repetition"]
    assert result["attempts"][-1]["status"] == "partial"
    assert result["observed_motion"]["partial_count"] == 1
    assert result["observed_motion"]["excluded_count"] == 0


def test_fewer_repetitions_never_get_reference_comparison():
    rows = cycles((30,))
    result = er.summarize(rows, len(rows) * .05)
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(30)
    assert result["metrics"][er.METRIC]["quality"]["status"] == "caution"
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


def test_stationary_low_angle_is_not_assumed_three_completed_attempts():
    rows = sample_rows([0.] * 100)
    result = er.summarize(rows, 5.)
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["observed_motion"]["max_angle_deg"] == 0
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


def test_missing_peak_invalidates_cycle_and_does_not_bridge_velocity():
    rows = cycles((30, 40, 50))
    rows[45]["raw"][er.METRIC] = None
    rows[45]["reasons"][er.METRIC] = ["right_wrist_missing_or_occluded"]
    er.add_time_series(rows)
    assert rows[45]["smooth"][er.METRIC] is None
    assert rows[46]["velocity"]["raw"][er.METRIC] is None
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 2
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(45)
    assert result["research_reference"]["threshold_comparison"] == "unavailable"
    assert result["observed_motion"]["completed_count"] == 2
    assert result["observed_motion"]["partial_count"] == 0
    assert result["observed_motion"]["excluded_count"] == 1


def test_reacquired_plateau_cannot_start_another_cycle_before_return():
    angles = [0.] * 14 + list(np.linspace(0, 20, 21)) + [None] + [20.] * 14
    # A 20 -> 40 -> 20 sub-excursion after loss is not a fresh complete rep.
    angles += list(np.linspace(20, 40, 21)) + [40.] * 10 + list(np.linspace(40, 20, 21)) + [20.] * 14
    rows = sample_rows(angles)
    result = er.summarize(rows, len(rows) * .05)
    assert result["repetitions"] == []
    assert result["attempts"][0]["status"] == "excluded"


def test_timestamp_gap_breaks_cycle_and_smoother():
    rows = cycles((30, 40, 50))
    rows[45]["duration_s"] = 1.05
    for row in rows[46:]:
        row["time_s"] += 1
    er.add_time_series(rows)
    assert rows[46]["smooth"][er.METRIC] == rows[46]["raw"][er.METRIC]
    result = er.summarize(rows, len(rows) * .05 + 1)
    assert len(result["repetitions"]) == 2
    assert "external_rotation_tracking_gap" in result["metrics"][er.METRIC]["quality"]["reasons"]


def test_threshold_is_strictly_less_than_and_does_not_produce_diagnosis():
    rows = cycles((59.1, 59.1, 59.1))
    result = er.summarize(rows, len(rows) * .05)
    assert result["research_reference"]["threshold_comparison"] == "at_or_above"
    assert result["research_reference"]["original_performance"]["device"] == "Kinect"
    assert result["research_reference"]["validation_status"] == "unvalidated"


def test_external_rotation_protocol_resolves():
    assert resolve_protocol("shoulder_external_rotation") == EXTERNAL_ROTATION_PROTOCOL
    assert resolve_protocol("shoulder_external_rotation", EXTERNAL_ROTATION_PROTOCOL) == EXTERNAL_ROTATION_PROTOCOL


def test_pipeline_exports_external_rotation_artifacts_without_elevation_alias(tmp_path, monkeypatch):
    angles = [r["raw"][er.METRIC] for r in cycles((40, 40, 40))]
    frame = np.zeros((720, 640, 3), dtype=np.uint8)
    info = VideoInfo(640, 720, 0, [i * .05 for i in range(len(angles))], [.05] * len(angles), 0.)
    monkeypatch.setattr(er, "inspect_video", lambda path: info)
    monkeypatch.setattr(er, "iter_frames", lambda path, info: ((i, t, .05, frame) for i, t in enumerate(info.timestamps)))
    monkeypatch.setattr(er.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(stdout=frame.tobytes()))
    iterator = iter(angles)
    result = analyze_video(tmp_path / "recording.mp4", tmp_path / "analysis", "right", "left",
                           movement_id="shoulder_external_rotation", estimator=lambda frame: points(next(iterator)))
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(40)
    assert result["representative_reference"] == er.METRIC
    assert result["versions"]["protocol"] == EXTERNAL_ROTATION_PROTOCOL
    saved = json.loads((tmp_path / "analysis" / "result.json").read_text())
    assert saved["research_reference"]["diagnostic_classification"] is None
    with (tmp_path / "analysis" / "frames.csv").open(encoding="utf-8-sig") as handle:
        data = list(csv.DictReader(handle))
    assert "external_rotation_deg_raw" in data[0]
    assert "projection_ratio" in data[0]
    assert "arm_elevation_deg_raw" not in data[0]
    assert {"unstabilized_angle_deg", "unstabilized_reasons", "unstabilized_projection_ratio",
            "unstabilized_reference_length_px"} <= data[0].keys()
    assert [float(row["unstabilized_angle_deg"]) for row in data] == pytest.approx(angles)
    assert all(float(row["unstabilized_reference_length_px"]) == pytest.approx(100) for row in data)
    assert any(abs(float(row["unstabilized_angle_deg"]) - float(row["external_rotation_deg_raw"])) > .1
               for row in data if row["external_rotation_deg_raw"])
    assert saved["versions"]["metric"] != "external-rotation-2d-v1"
    assert saved["versions"]["quality"] != "external-rotation-pilot-v1"
    with (tmp_path / "analysis" / "keypoints.csv").open(encoding="utf-8-sig") as handle:
        keypoints = list(csv.DictReader(handle))
        landmarks = {row["keypoint"] for row in keypoints}
    assert {"left_wrist", "right_wrist", "left_shoulder", "right_shoulder"} <= landmarks
    wrist = next(row for row in keypoints if row["frame"] == "30" and row["keypoint"] == "right_wrist")
    original_wrist = points(angles[30])[KEYPOINT_NAMES.index("right_wrist")]
    assert [float(wrist[field]) for field in ("x", "y", "score")] == pytest.approx(original_wrist)


def _warm_tracker(angle=30):
    tracker = er.ExternalRotationTracker("right", 640, 720)
    for index in range(10):
        tracker.update(points(angle), index * .05, .05)
    return tracker


def _invalidate_rows(rows, indices, reason):
    for index in indices:
        rows[index]["raw"][er.METRIC] = None
        rows[index]["reasons"][er.METRIC] = [reason]
    er.add_time_series(rows)
    return rows


def test_tracker_filters_coordinates_before_a_brief_geometry_failure():
    tracker = _warm_tracker()
    noisy = points(30)
    noisy[KEYPOINT_NAMES.index("right_wrist"), 1] += 21
    result = tracker.update(noisy, .5, .05)
    assert "external_rotation_forearm_not_horizontal" in result["raw_geometry"]["reasons"]
    assert result["raw_geometry"]["angle_deg"] is None
    assert result["angle_deg"] == pytest.approx(30)
    # A sustained posture violation must not remain hidden by the earlier pose.
    for index in range(11, 20):
        result = tracker.update(noisy, index * .05, .05)
    assert result["angle_deg"] is None
    assert "external_rotation_forearm_not_horizontal" in result["reasons"]


def test_tracker_stabilizes_reference_without_clipping_raw_projection_ratio():
    tracker = _warm_tracker(80)
    noisy = points(80)
    noisy[KEYPOINT_NAMES.index("left_wrist"), 1] -= 8
    result = tracker.update(noisy, .5, .05)
    assert result["raw_geometry"]["projection_ratio"] > 1
    assert "external_rotation_projection_out_of_domain" in result["raw_geometry"]["reasons"]
    assert result["reference_length_px"] == pytest.approx(100)
    assert result["angle_deg"] == pytest.approx(80)


@pytest.mark.parametrize("interruption", ["missing_joint", "tracking_lost", "timestamp_gap"])
def test_tracker_discards_old_geometry_after_observation_discontinuity(interruption):
    tracker = _warm_tracker()
    if interruption == "missing_joint":
        missing = points(30)
        missing[KEYPOINT_NAMES.index("right_wrist"), 2] = .1
        invalid = tracker.update(missing, .5, .05)
        assert invalid["angle_deg"] is None
        assert "right_wrist_missing_or_occluded" in invalid["reasons"]
        resumed_at = .55
    elif interruption == "tracking_lost":
        invalid = tracker.update(points(30), .5, .05, tracking_reason="tracking_lost")
        assert invalid["angle_deg"] is None
        assert "tracking_lost" in invalid["reasons"]
        resumed_at = .55
    else:
        resumed_at = 1.1
    # The first new observation is 70 degrees, not a median containing old 30s.
    resumed = tracker.update(points(70), resumed_at, .05)
    assert resumed["angle_deg"] == pytest.approx(70)


def test_tracker_does_not_stabilize_a_persistent_out_of_domain_pose_into_range():
    tracker = _warm_tracker(80)
    invalid = points(80)
    invalid[KEYPOINT_NAMES.index("right_wrist"), 0] = 130
    for index in range(10, 20):
        result = tracker.update(invalid, index * .05, .05)
    assert result["angle_deg"] is None
    assert result["projection_ratio"] == pytest.approx(1.1)
    assert "external_rotation_projection_out_of_domain" in result["reasons"]


def test_short_low_angle_geometry_gap_preserves_observed_peak_and_return_with_caution():
    rows = _invalidate_rows(cycles((30, 40, 50)), [25], "external_rotation_forearm_not_horizontal")
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(40)
    assert result["metrics"][er.METRIC]["quality"]["status"] == "caution"
    # Retaining a repetition must not fabricate the unavailable frame or velocity.
    assert rows[25]["raw"][er.METRIC] is None
    assert rows[25]["smooth"][er.METRIC] is None
    assert rows[26]["velocity"]["raw"][er.METRIC] is None
    assert result["repetitions"][0]["peak_angle_deg"] == pytest.approx(30)


@pytest.mark.parametrize("indices,reason", [
    ([56], "external_rotation_forearm_not_horizontal"),  # Observed peak plateau.
    ([25, 26, 27, 28], "external_rotation_forearm_not_horizontal"),
    ([25], "external_rotation_projection_out_of_domain"),
    ([25], "right_wrist_missing_or_occluded"),
    ([25], "tracking_lost"),
])
def test_geometry_gap_policy_never_bridges_a_peak_long_gap_or_missing_observation(indices, reason):
    rows = _invalidate_rows(cycles((30, 40, 50)), indices, reason)
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 2
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(45)
    assert result["observed_motion"]["excluded_count"] == 1
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


@pytest.mark.parametrize("baseline,peak", [(0, 10), (-4, 3.5)])
def test_brief_angle_pulses_do_not_become_three_repetitions(baseline, peak):
    angles = [float(baseline)] * 14
    for _ in range(3):
        angles += [float(peak)] * 4 + [float(baseline)] * 14
    rows = sample_rows(angles)
    result = er.summarize(rows, len(rows) * .05)
    assert result["repetitions"] == []
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


def test_small_sustained_excursions_with_negative_start_are_still_measurements():
    rows = cycles((4, 4, 4), start=-4)
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(4)
    assert result["metrics"][er.METRIC]["baseline"] == pytest.approx(-4)


def test_large_excluded_attempt_prevents_small_completed_cycles_from_becoming_representative():
    rows = _invalidate_rows(cycles((70, 10, 10, 10)), [56], "right_wrist_missing_or_occluded")
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["metrics"][er.METRIC]["quality"]["status"] == "unavailable"
    assert result["observed_motion"]["max_angle_deg"] == pytest.approx(70)
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


def test_excluded_peak_is_compared_with_completed_mean_not_largest_completed_peak():
    rows = _invalidate_rows(cycles((70, 65, 10, 10)), [56], "right_wrist_missing_or_occluded")
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    assert max(rep["peak_angle_deg"] for rep in result["repetitions"]) == pytest.approx(65)
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["observed_motion"]["max_angle_deg"] == pytest.approx(70)


def test_early_dropout_retains_later_observed_excluded_peak_for_selection_bias():
    angles = [0.] * 14 + list(np.linspace(0, 10, 11)) + [None]
    angles += list(np.linspace(10, 70, 31)) + [70.] * 10
    angles += list(np.linspace(70, 0, 41)) + [0.] * 14
    angles += [row["raw"][er.METRIC] for row in cycles((10, 10, 10))]
    rows = sample_rows(angles)
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 3
    excluded = [attempt for attempt in result["attempts"] if attempt["status"] == "excluded"]
    assert max(attempt["peak_angle_deg"] for attempt in excluded) == pytest.approx(70)
    largest = max(excluded, key=lambda attempt: attempt["peak_angle_deg"])
    assert largest["observed_peak_angle_deg"] == pytest.approx(70)
    assert largest["observed_peak_frame"] == largest["peak_frame"]
    assert largest["observed_peak_time_s"] == largest["peak_time_s"]
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["observed_motion"]["max_angle_deg"] == pytest.approx(70)
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


def _offset_test_arm(angle, outward_pixels, side="right", mirrored=False):
    kp = points(angle, side, mirrored)
    other = "left" if side == "right" else "right"
    direction = 1 if kp[KEYPOINT_NAMES.index(f"{side}_shoulder"), 0] > kp[KEYPOINT_NAMES.index(f"{other}_shoulder"), 0] else -1
    for part in ("elbow", "wrist"):
        kp[KEYPOINT_NAMES.index(f"{side}_{part}"), 0] += direction * outward_pixels
    return kp


@pytest.mark.parametrize("side", ["left", "right"])
@pytest.mark.parametrize("mirrored", [False, True])
@pytest.mark.parametrize("outward_pixels", [-55, 55])
def test_nonvertical_starting_upperarm_does_not_erase_computable_projection(side, mirrored, outward_pixels):
    kp = _offset_test_arm(30, outward_pixels, side, mirrored)
    result = er.calculate_external_rotation(kp, side, 640, 720)
    assert result["upperarm_horizontal_ratio"] > .3
    assert result["projection_ratio"] == pytest.approx(.5)
    assert result["angle_deg"] == pytest.approx(30)
    assert "external_rotation_upperarm_not_at_side" not in result["reasons"]
    assert result["upperarm_direction_deg"] == pytest.approx(math.degrees(math.atan2(outward_pixels, 140)))


def _analyze_pose_sequence(tmp_path, monkeypatch, poses):
    frame = np.zeros((720, 640, 3), dtype=np.uint8)
    info = VideoInfo(640, 720, 0, [i * .05 for i in range(len(poses))], [.05] * len(poses), 0.)
    monkeypatch.setattr(er, "inspect_video", lambda path: info)
    monkeypatch.setattr(er, "iter_frames", lambda path, info: ((i, t, .05, frame) for i, t in enumerate(info.timestamps)))
    monkeypatch.setattr(er.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(stdout=frame.tobytes()))
    iterator = iter(poses)
    return analyze_video(tmp_path / "recording.mp4", tmp_path / "analysis", "right", "left",
                         movement_id="shoulder_external_rotation", estimator=lambda frame: next(iterator))


def test_stable_nonvertical_upperarm_is_its_own_starting_posture(tmp_path, monkeypatch):
    angles = [row["raw"][er.METRIC] for row in cycles((30, 40, 50))]
    result = _analyze_pose_sequence(tmp_path, monkeypatch, [_offset_test_arm(angle, 55) for angle in angles])
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(40)
    for rep in result["repetitions"]:
        posture = rep["posture"]
        assert posture["baseline_upperarm_deg"] == pytest.approx(math.degrees(math.atan2(55, 140)), abs=.1)
        assert posture["max_upperarm_change_deg"] == pytest.approx(0, abs=.1)
        assert posture["peak_upperarm_change_deg"] == pytest.approx(0, abs=.1)


def test_upperarm_change_is_reported_without_discarding_computable_cycles(tmp_path, monkeypatch):
    angles = [row["raw"][er.METRIC] for row in cycles((30, 40, 50))]
    result = _analyze_pose_sequence(tmp_path, monkeypatch, [
        _offset_test_arm(angle, 55 + 45 * angle / 50) for angle in angles
    ])
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(40)
    changes = [rep["posture"]["max_upperarm_change_deg"] for rep in result["repetitions"]]
    assert max(changes) > 10
    for rep in result["repetitions"]:
        assert rep["posture"]["baseline_upperarm_deg"] == pytest.approx(math.degrees(math.atan2(55, 140)), abs=.5)
        assert rep["posture"]["peak_upperarm_change_deg"] > 5
    assert "external_rotation_upperarm_not_at_side" not in result["metrics"][er.METRIC]["quality"]["reasons"]


def test_distinct_minor_movements_are_retained_outside_the_representative_repetition_group():
    rows = cycles((8, 70, 8, 75, 12, 80))
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["attempts"]) == 6
    assert len(result["repetitions"]) == 3
    assert [rep["peak_angle_deg"] for rep in result["repetitions"]] == pytest.approx([70, 75, 80])
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(75)
    minor = [attempt for attempt in result["attempts"] if attempt["reason"] == "external_rotation_minor_movement"]
    assert len(minor) == 3
    assert [attempt["peak_angle_deg"] for attempt in minor] == pytest.approx([8, 8, 12])
    assert all(attempt["status"] == "excluded" for attempt in minor)


def test_one_large_movement_cannot_erase_a_group_of_smaller_completed_movements():
    rows = cycles((8, 10, 12, 80))
    result = er.summarize(rows, len(rows) * .05)
    assert len(result["repetitions"]) == 4
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(27.5)
    assert not any(attempt["reason"] == "external_rotation_minor_movement" for attempt in result["attempts"])


def test_out_of_domain_peak_preserves_observed_motion_count_without_inventing_angles(tmp_path, monkeypatch):
    ratios = [0.] * 14
    for _ in range(3):
        ratios += list(np.linspace(0, 1.1, 41)) + [1.1] * 10
        ratios += list(np.linspace(1.1, 0, 41)) + [0.] * 14
    poses = []
    for ratio in ratios:
        kp = points(0)
        kp[KEYPOINT_NAMES.index("right_wrist"), 0] = 240 - 100 * ratio
        poses.append(kp)
    result = _analyze_pose_sequence(tmp_path, monkeypatch, poses)
    assert result["observed_motion"]["completed_count"] == 3
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["research_reference"]["threshold_comparison"] == "unavailable"
    assert "external_rotation_projection_out_of_domain" in result["metrics"][er.METRIC]["quality"]["reasons"]
    with (tmp_path / "analysis" / "frames.csv").open(encoding="utf-8-sig") as handle:
        invalid = [row for row in csv.DictReader(handle) if float(row["projection_ratio"]) > 1]
    assert invalid
    assert all(row["external_rotation_deg_raw"] == "" for row in invalid)


def test_reference_arm_length_changes_cannot_create_test_arm_cycles():
    lengths = [100.] * 14
    for _ in range(3):
        lengths += list(np.linspace(100, 90, 41)) + [90.] * 10
        lengths += list(np.linspace(90, 100, 41)) + [100.] * 14
    tracker = er.ExternalRotationTracker("right", 640, 720)
    rows = []
    for index, length in enumerate(lengths):
        kp = points(math.degrees(math.asin(.8)))
        # The selected shoulder, elbow and wrist never move; only the other
        # forearm changes projected length. It cannot be a selected-arm cycle.
        kp[KEYPOINT_NAMES.index("left_wrist"), 1] = 290 + length
        geometry = tracker.update(kp, index * .05, .05)
        rows.append({"frame": index, "time_s": index * .05, "duration_s": .05,
                     "raw": {er.METRIC: geometry["angle_deg"]},
                     "reasons": {er.METRIC: geometry["reasons"]}, "geometry": geometry})
    assert all(row["geometry"]["motion_reference_length_px"] == pytest.approx(100) for row in rows)
    assert all(row["geometry"]["motion_phase_deg"] == pytest.approx(math.degrees(math.atan2(80, 100))) for row in rows)
    measured_angles = [row["raw"][er.METRIC] for row in rows]
    assert max(measured_angles) - min(measured_angles) > 5
    er.add_time_series(rows)
    result = er.summarize(rows, len(rows) * .05)
    assert result["repetitions"] == []
    assert result["observed_motion"]["completed_count"] == 0
    assert result["metrics"][er.METRIC]["value"] is None


def test_abrupt_reference_scale_change_breaks_phase_before_recalibration():
    tracker = _warm_tracker(30)
    changed_scale = points(30)
    changed_scale[KEYPOINT_NAMES.index("left_wrist"), 1] = 370  # 100 -> 80 px.
    discontinuity = tracker.update(changed_scale, .5, .05)
    assert discontinuity["motion_phase_deg"] is None
    resumed = tracker.update(changed_scale, .55, .05)
    assert resumed["motion_reference_length_px"] == pytest.approx(80)
    assert resumed["motion_phase_deg"] == pytest.approx(math.degrees(math.atan2(50, 80)))


def _rows_with_observed_projection_phase(peaks=(70, 70, 70)):
    rows = cycles(peaks)
    for row in rows:
        angle = row["raw"][er.METRIC]
        row["geometry"] = {
            "motion_phase_deg": math.degrees(math.atan(math.sin(math.radians(angle))))
        }
    er.add_time_series(rows)
    return rows


def test_supported_observed_peak_survives_a_lower_phase_angle_failure():
    rows = _rows_with_observed_projection_phase()
    missing_index = 48  # Close to the maximum, but a later higher phase is observed.
    _invalidate_rows(rows, [missing_index], "external_rotation_reference_arm_not_hanging")
    result = er.summarize(rows, len(rows) * .05)
    rep = result["repetitions"][0]
    phase_peak = max(row["motion_phase"] for row in rows[:120])
    assert 0 < phase_peak - rows[missing_index]["motion_phase"] < 3
    assert len(result["repetitions"]) == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(70)
    assert rep["peak_measurable"] is True
    assert rep["peak_angle_deg"] == pytest.approx(70)
    assert rep["peak_support"]["phase_peak_observed"] is True
    assert rep["peak_support"]["method"] == "continuous_valid_angle_window"
    assert rep["peak_support"]["sample_window_seconds"] >= rep["peak_support"]["minimum_window_seconds"] - 1e-9
    assert "external_rotation_angle_samples_missing" in rep["quality_warnings"]
    assert result["metrics"][er.METRIC]["quality"]["status"] == "caution"
    assert result["research_reference"]["threshold_comparison"] == "unavailable"
    assert rows[missing_index]["raw"][er.METRIC] is None
    assert rows[missing_index]["smooth"][er.METRIC] is None
    assert rows[missing_index + 1]["velocity"]["raw"][er.METRIC] is None


def test_higher_unmeasurable_projection_peak_cannot_use_a_lower_supported_angle():
    rows = _rows_with_observed_projection_phase()
    _invalidate_rows(rows, range(51, 69), "external_rotation_projection_out_of_domain")
    result = er.summarize(rows, len(rows) * .05)
    rep = result["repetitions"][0]
    assert len(result["repetitions"]) == 3  # Motion count remains independently observed.
    assert rep["status"] == "completed"
    assert rep["peak_measurable"] is False
    assert rep["peak_support"]["phase_peak_observed"] is False
    assert rep["metrics"][er.METRIC]["value"] is None
    assert "external_rotation_peak_not_measurable" in rep["quality_warnings"]
    assert result["metrics"][er.METRIC]["value"] is None
    assert result["research_reference"]["threshold_comparison"] == "unavailable"


def test_one_frame_high_angle_after_missing_is_audit_only_not_supported_peak():
    rows = _rows_with_observed_projection_phase((60, 60, 60))
    _invalidate_rows(rows, [48], "external_rotation_reference_arm_not_hanging")
    rows[49]["raw"][er.METRIC] = 87.0
    er.add_time_series(rows)
    result = er.summarize(rows, len(rows) * .05)
    rep = result["repetitions"][0]
    assert rows[49]["smooth"][er.METRIC] == pytest.approx(87)
    assert rows[49]["angle_supported"] is False
    assert rows[50]["angle_supported"] is False
    assert rep["observed_peak_angle_deg"] == pytest.approx(87)
    assert rep["peak_angle_deg"] == pytest.approx(60)
    assert rep["metrics"][er.METRIC]["value"] == pytest.approx(60)
    assert rep["peak_measurable"] is True
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(60)
    assert result["metrics"][er.METRIC]["quality"]["status"] == "caution"


def test_angle_support_requires_the_same_fully_valid_window_as_projection_phase():
    # A high projection remains in the phase median after angle observations
    # resume. It must not certify an angle from a shorter, post-gap window.
    rows = sample_rows([20., 20., None, 20., 20., 20., 20., 20.], dt=.04)
    for index, row in enumerate(rows):
        row["geometry"] = {"motion_phase_deg": 40. if index == 2 else 20.}
    er.add_time_series(rows)
    assert rows[2]["angle_supported"] is False
    assert rows[3]["angle_supported"] is False
    assert rows[4]["angle_supported"] is False
    assert rows[5]["angle_supported"] is False
    assert rows[6]["angle_supported"] is True
    assert rows[6]["angle_support_seconds"] >= .15 - 1e-9
    assert rows[6]["smooth"][er.METRIC] == pytest.approx(20)
    assert rows[6]["motion_phase"] == pytest.approx(20)


def test_pipeline_recovers_supported_peak_after_temporary_reference_pose_failure(tmp_path, monkeypatch):
    angles = [row["raw"][er.METRIC] for row in cycles((70, 70, 70))]
    poses = [points(angle) for angle in angles]
    # Keep every joint visible, but temporarily violate the reference forearm
    # posture before the actual peak. No angle is filled across that violation.
    for index in range(45, 52):
        poses[index][KEYPOINT_NAMES.index("left_wrist"), 0] += 30
    result = _analyze_pose_sequence(tmp_path, monkeypatch, poses)
    assert result["observed_motion"]["completed_count"] == 3
    assert result["metrics"][er.METRIC]["value"] == pytest.approx(70)
    assert all(rep["peak_measurable"] for rep in result["repetitions"])
    assert result["metrics"][er.METRIC]["quality"]["status"] == "caution"
    assert result["research_reference"]["threshold_comparison"] == "unavailable"
    saved = json.loads((tmp_path / "analysis" / "result.json").read_text())
    first = saved["repetitions"][0]
    assert first["peak_support"]["phase_peak_observed"] is True
    assert first["peak_support"]["method"] == "continuous_valid_angle_window"
    assert first["observed_peak_angle_deg"] == pytest.approx(70)
    with (tmp_path / "analysis" / "frames.csv").open(encoding="utf-8-sig") as handle:
        invalid = [row for row in csv.DictReader(handle)
                   if "external_rotation_reference_arm_not_hanging" in row["external_rotation_deg_reasons"]]
    assert invalid
    assert all(row["external_rotation_deg_raw"] == "" for row in invalid)
