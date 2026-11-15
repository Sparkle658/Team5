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
    ("right_elbow", (290, 290), "external_rotation_upperarm_not_at_side"),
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
    assert result["metrics"]["arm_elevation_deg"]["value"] is None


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


def test_protocol_resolves_and_rejects_markers_before_reading_video(tmp_path):
    assert resolve_protocol("shoulder_external_rotation") == EXTERNAL_ROTATION_PROTOCOL
    assert resolve_protocol("shoulder_external_rotation", EXTERNAL_ROTATION_PROTOCOL) == EXTERNAL_ROTATION_PROTOCOL
    with pytest.raises(ValueError):
        analyze_video(tmp_path / "missing.mp4", tmp_path, "right", "right", reference_mode="aruco_pair", movement_id="shoulder_external_rotation")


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
    with (tmp_path / "analysis" / "keypoints.csv").open(encoding="utf-8-sig") as handle:
        landmarks = {row["keypoint"] for row in csv.DictReader(handle)}
    assert {"left_wrist", "right_wrist", "left_shoulder", "right_shoulder"} <= landmarks
