"""Synthetic geometry/quality regression cases. Execution is left to the user."""
import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis.metrics import (METRICS, REPETITION_REFERENCE, THORAX_METRICS, add_time_series,
                              apply_marker_baseline, calculate_metrics, detect_repetitions, summarize)


def points(side="right", mirror=False, ear_score=1):
    kp = np.zeros((17, 3))
    # Deliberately unavailable lower-body outputs: the v2 path must never read them.
    kp[11:] = np.nan
    coordinates = {"shoulder": (100, 100), "elbow": (160, 100), "wrist": (220, 100), "ear": (120, 60)}
    for part, (x, y) in coordinates.items():
        kp[KEYPOINT_NAMES.index(f"{side}_{part}")] = (300 - x if mirror else x, y, ear_score if part == "ear" else 1)
    return kp


def reference(mirror=False):
    x = 200 if mirror else 100
    return {"status": "available", "upper": [x, 130], "lower": [x, 190], "separation_px": 60.0}


def recording(head_missing=False, marker_free=False):
    angles = [0] * 30 + ([0, 15, 30, 60, 90, 120, 90, 60, 30, 20, 0, 0] * 3)
    rows = []
    for i, angle in enumerate(angles):
        values = {"arm_trunk_angle_deg": float(angle), "trunk_tilt_deg": 0.0,
                  "head_trunk_angle_deg": None if head_missing else 10.0,
                  "arm_elevation_deg": float(angle), "elbow_angle_deg": 180.0,
                  "shoulder_rise_ratio": 0.0}
        if marker_free:
            values.update(dict.fromkeys(THORAX_METRICS))
        rows.append({"frame": i, "time_s": i / 10, "duration_s": 0.1, "raw": dict(values), "smooth": dict(values), "reasons": {m: [] for m in METRICS}})
    return rows


def test_signed_angles_preserved_when_side_and_view_mirror():
    right, _ = calculate_metrics(points(), "right", "right", 300, 300, reference())
    left, _ = calculate_metrics(points("left", mirror=True), "left", "left", 300, 300, reference(mirror=True))
    assert right[METRICS[0]] == pytest.approx(90)
    assert right[METRICS[1]] == pytest.approx(0)
    assert right[METRICS[2]] == pytest.approx(26.565051)
    for metric in METRICS:
        assert left[metric] == (pytest.approx(right[metric]) if right[metric] is not None else None)


def test_ear_occlusion_only_removes_head_metric():
    values, reasons = calculate_metrics(points(ear_score=0.2), "right", "right", 300, 300, reference())
    assert values[METRICS[0]] is not None
    assert values[METRICS[1]] is not None
    assert values[METRICS[2]] is None
    assert "ear_missing_or_occluded" in reasons[METRICS[2]]
    rows = recording(head_missing=True)
    result = summarize(rows, len(rows) / 10)
    assert result["metrics"][METRICS[0]]["quality"]["status"] == "available"
    assert result["metrics"][METRICS[2]]["value"] is None


def test_three_repetitions_use_trunk_and_head_at_arm_peak():
    rows = recording()
    for row in rows:
        if row["smooth"][METRICS[0]] == 120:
            row["smooth"][METRICS[1]] = -8.0
            row["smooth"][METRICS[2]] = 15.0
    result = summarize(rows, len(rows) / 10)
    assert len(result["repetitions"]) == 3
    assert result["metrics"][METRICS[0]]["value"] == pytest.approx(120)
    assert result["metrics"][METRICS[1]]["value"] == pytest.approx(-8)
    assert result["metrics"][METRICS[2]]["change"] == pytest.approx(5)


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
    values, reasons = calculate_metrics(kp, "right", "right", 300, 300, reference())
    assert values[METRICS[0]] is None
    assert values[METRICS[1]] == 0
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


def test_no_markers_never_substitutes_camera_vertical_for_thorax():
    values, reasons = calculate_metrics(points(), "right", "right", 300, 300)
    assert values["arm_elevation_deg"] == pytest.approx(90)
    assert values["elbow_angle_deg"] == pytest.approx(180)
    for name in THORAX_METRICS:
        assert values[name] is None
        assert "thorax_reference_missing" in reasons[name]
    rows = recording(marker_free=True)
    result = summarize(rows, len(rows) / 10)
    assert len(result["repetitions"]) == 3
    assert result["metrics"]["arm_elevation_deg"]["value"] == 120
    assert result["metrics"]["arm_trunk_angle_deg"]["value"] is None
    assert result["repetition_reference"] == "arm_elevation_deg"


def test_relative_peak_and_camera_peak_are_distinct_and_values_synchronous():
    rows = recording()
    for row in rows:
        if row["raw"]["arm_elevation_deg"] == 90:
            for kind in ("raw", "smooth"):
                row[kind].update(arm_trunk_angle_deg=150, trunk_tilt_deg=-12,
                                 head_trunk_angle_deg=20, shoulder_rise_ratio=0.1)
    result = summarize(rows, len(rows) / 10)
    for rep in result["repetitions"]:
        assert rep["relative_peak_frame"] != rep["global_peak_frame"]
        for name, expected in (("arm_trunk_angle_deg", 150), ("trunk_tilt_deg", -12),
                               ("head_trunk_angle_deg", 20), ("shoulder_rise_ratio", 0.1)):
            assert rep["metrics"][name]["value"] == pytest.approx(expected)
            assert rep["metrics"][name]["sample_frame"] == rep["relative_peak_frame"]
        assert rep["metrics"]["arm_elevation_deg"]["sample_frame"] == rep["global_peak_frame"]


def test_long_marker_loss_invalidates_relative_maximum_without_losing_camera_reps():
    rows = recording()
    for row in rows[32:38]:
        for kind in ("raw", "smooth"):
            for name in THORAX_METRICS:
                row[kind][name] = None
    result = summarize(rows, len(rows) / 10)
    assert len(result["repetitions"]) == 3
    rep = result["repetitions"][0]
    assert rep["relative_peak_frame"] is None
    assert rep["metrics"]["arm_trunk_angle_deg"]["value"] is None
    assert rep["metrics"]["arm_elevation_deg"]["valid"]


def test_marker_normalization_uses_initial_separation_even_if_current_scale_changes():
    rows = recording()
    for row in rows:
        before = row["time_s"] < 3
        row["marker"] = {"status": "available", "separation_px": 60.0 if before else 120.0}
        row["shoulder_projection_px"] = 30.0 if before else 42.0
        row["raw"]["shoulder_rise_ratio"] = None
        row["reasons"]["shoulder_rise_ratio"] = ["baseline_marker_reference_missing"]
    baseline = apply_marker_baseline(rows, len(rows) / 10)
    assert baseline["valid"]
    assert baseline["separation_px"] == 60
    assert rows[35]["raw"]["shoulder_rise_ratio"] == pytest.approx(0.2)
    assert rows[0]["raw"]["shoulder_rise_ratio"] == 0


def test_moving_marker_baseline_suppresses_shoulder_ratio():
    rows = recording()
    for row in rows:
        row["marker"] = {"status": "available", "separation_px": 60.0}
        row["shoulder_projection_px"] = float(row["frame"])
        row["raw"]["shoulder_rise_ratio"] = None
    assert not apply_marker_baseline(rows, len(rows) / 10)["valid"]
    assert all(row["raw"]["shoulder_rise_ratio"] is None for row in rows)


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


def test_signed_head_wrap_uses_circular_mean_velocity_and_baseline():
    rows = recording()
    for row in rows:
        row["raw"]["head_trunk_angle_deg"] = 179.0 if row["frame"] % 2 == 0 else -179.0
    add_time_series(rows)
    assert abs(rows[1]["smooth"]["head_trunk_angle_deg"]) == pytest.approx(180)
    assert rows[1]["velocity"]["raw"]["head_trunk_angle_deg"] == pytest.approx(20)
    result = summarize(rows, len(rows) / 10)
    assert result["metrics"]["head_trunk_angle_deg"]["quality"]["baseline_valid"]
    assert abs(result["metrics"]["head_trunk_angle_deg"]["baseline"]) == pytest.approx(180)
