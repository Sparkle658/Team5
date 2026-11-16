"""Synthetic camera-vertical geometry and motion-quality regression cases."""
import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis.metrics import (METRICS, REPETITION_REFERENCE, add_time_series,
                              calculate_metrics, detect_repetitions, summarize)


def points(side="right", mirror=False, ear_score=1):
    kp = np.zeros((17, 3))
    # Deliberately unavailable lower-body outputs: the v2 path must never read them.
    kp[11:] = np.nan
    coordinates = {"shoulder": (100, 100), "elbow": (160, 100), "wrist": (220, 100), "ear": (120, 60)}
    for part, (x, y) in coordinates.items():
        kp[KEYPOINT_NAMES.index(f"{side}_{part}")] = (300 - x if mirror else x, y, ear_score if part == "ear" else 1)
    return kp


def recording():
    angles = [0] * 30 + ([0, 15, 30, 60, 90, 120, 90, 60, 30, 20, 0, 0] * 3)
    rows = []
    for i, angle in enumerate(angles):
        values = {"arm_elevation_deg": float(angle), "elbow_angle_deg": 180.0}
        rows.append({"frame": i, "time_s": i / 10, "duration_s": 0.1, "raw": dict(values), "smooth": dict(values), "reasons": {m: [] for m in METRICS}})
    return rows


def test_arm_angles_preserved_when_side_and_view_mirror():
    right, _ = calculate_metrics(points(), "right", "right", 300, 300)
    left, _ = calculate_metrics(points("left", mirror=True), "left", "left", 300, 300)
    assert right == pytest.approx({"arm_elevation_deg": 90, "elbow_angle_deg": 180})
    assert left == pytest.approx(right)


def test_ear_and_lower_body_are_not_required_for_arm_angles():
    values, reasons = calculate_metrics(points(ear_score=0.2), "right", "right", 300, 300)
    assert values == pytest.approx({"arm_elevation_deg": 90, "elbow_angle_deg": 180})
    assert all(not failures for failures in reasons.values())


def test_wrist_occlusion_only_removes_elbow_angle():
    kp = points()
    kp[KEYPOINT_NAMES.index("right_wrist"), 2] = 0.2
    values, reasons = calculate_metrics(kp, "right", "right", 300, 300)
    assert values["arm_elevation_deg"] == pytest.approx(90)
    assert values["elbow_angle_deg"] is None
    assert reasons["arm_elevation_deg"] == []
    assert "wrist_missing_or_occluded" in reasons["elbow_angle_deg"]


def test_three_repetitions_sample_elbow_at_camera_arm_peak():
    rows = recording()
    for row in rows:
        if row["smooth"]["arm_elevation_deg"] == 120:
            row["smooth"]["elbow_angle_deg"] = 165.0
    result = summarize(rows, len(rows) / 10)
    assert len(result["repetitions"]) == 3
    assert result["metrics"]["arm_elevation_deg"]["value"] == pytest.approx(120)
    assert result["metrics"]["elbow_angle_deg"]["value"] == pytest.approx(165)
    assert result["metrics"]["elbow_angle_deg"]["change"] == pytest.approx(-15)
    for rep in result["repetitions"]:
        for metric in rep["metrics"].values():
            assert metric["sample_frame"] == rep["global_peak_frame"]
            assert metric["sample_reference"] == REPETITION_REFERENCE


def test_missing_initial_baseline_suppresses_changes():
    rows = recording()
    for row in rows[:30]:
        row["raw"] = dict.fromkeys(METRICS)
        row["smooth"] = dict.fromkeys(METRICS)
    result = summarize(rows, len(rows) / 10)
    assert all(metric["baseline"] is None and metric["change"] is None for metric in result["metrics"].values())


def test_incomplete_repetition_is_explicitly_excluded():
    rows = recording()[:36]
    excluded = []
    assert detect_repetitions(rows, excluded) == []
    assert excluded[-1]["reason"] == "incomplete_repetition"


def test_outside_frame_coordinate_is_missing_not_zero_angle():
    kp = points()
    kp[KEYPOINT_NAMES.index("right_elbow"), 0] = 350
    values, reasons = calculate_metrics(kp, "right", "right", 300, 300)
    assert values[METRICS[0]] is None
    assert values[METRICS[1]] is None
    assert "elbow_outside_frame" in reasons[METRICS[0]]


def test_small_movement_has_explicit_range_reason_and_no_repetitions():
    rows = recording()
    for row in rows:
        row["raw"][REPETITION_REFERENCE] = min(row["raw"][REPETITION_REFERENCE], 25.0)
        row["smooth"][REPETITION_REFERENCE] = min(row["smooth"][REPETITION_REFERENCE], 25.0)
    result = summarize(rows, len(rows) / 10)
    assert result["repetitions"] == []
    for metric in result["metrics"].values():
        assert metric["value"] is None
        assert "repetition_range_not_reached" in metric["quality"]["reasons"]


def test_incomplete_repetition_reason_reaches_metric_quality():
    rows = recording()[:36]
    result = summarize(rows, len(rows) / 10)
    assert result["repetitions"] == []
    assert "incomplete_repetition" in result["metrics"][METRICS[0]]["quality"]["reasons"]


def test_analysis_emits_only_camera_arm_and_elbow_measurements():
    rows = recording()
    result = summarize(rows, len(rows) / 10)
    assert set(result["metrics"]) == {"arm_elevation_deg", "elbow_angle_deg"}
    assert len(result["repetitions"]) == 3
    assert result["metrics"]["arm_elevation_deg"]["value"] == 120
    assert result["repetition_reference"] == "arm_elevation_deg"
    assert result["metrics"]["arm_elevation_deg"]["reference"] == "camera_vertical"
    assert result["metrics"]["elbow_angle_deg"]["reference"] == "upperarm_forearm"


def test_velocity_uses_pts_and_does_not_bridge_long_or_missing_samples():
    rows = recording()[:5]
    for row, timestamp, angle in zip(rows, (0, 0.1, 0.35, 1.0, 1.1), (0, 10, 35, 45, None)):
        row["time_s"] = timestamp
        row["raw"]["arm_elevation_deg"] = angle
    add_time_series(rows)
    assert rows[1]["velocity"]["raw"]["arm_elevation_deg"] == pytest.approx(100)
    assert rows[2]["velocity"]["raw"]["arm_elevation_deg"] == pytest.approx(100)
    assert rows[3]["velocity"]["raw"]["arm_elevation_deg"] is None
    assert rows[3]["smooth"]["arm_elevation_deg"] == 45
    assert rows[4]["velocity"]["smooth"]["arm_elevation_deg"] is None


def test_phase_and_angle_band_timing_distinguishes_partial_range():
    rows = recording()
    result = summarize(rows, len(rows) / 10)
    dynamics = result["dynamics"]["repetitions"][0]
    assert dynamics["ascent_60_120"]["duration_s"] == pytest.approx(0.2)
    assert dynamics["ascent_60_120"]["mean_velocity_deg_s"] == pytest.approx(300)
    assert dynamics["descent_60_120"]["mean_velocity_deg_s"] == pytest.approx(-300)
    assert dynamics["ascent_60_120"]["range_fully_traversed"]
    # The hysteresis-defined repetition starts at 15 degrees; do not claim full 0–60.
    assert dynamics["ascent_0_60"]["valid"]
    assert not dynamics["ascent_0_60"]["range_fully_traversed"]


def test_short_sample_loss_invalidates_phase_velocity_without_interpolation():
    rows = recording()
    rows[33]["raw"]["arm_elevation_deg"] = None
    rows[33]["smooth"]["arm_elevation_deg"] = None
    result = summarize(rows, len(rows) / 10)
    phase = result["dynamics"]["repetitions"][0]["ascent"]
    assert not phase["valid"]
    assert phase["mean_velocity_deg_s"] is None


def test_timestamp_gap_excludes_the_interrupted_repetition():
    rows = recording()
    rows[33]["duration_s"] = 1.1
    for row in rows[34:]:
        row["time_s"] += 1
    result = summarize(rows, len(rows) / 10 + 1)
    assert len(result["repetitions"]) == 2
    assert "timestamp_gap_at_least_0.5_seconds" in [item["reason"] for item in result["repetition_exclusions"]]
