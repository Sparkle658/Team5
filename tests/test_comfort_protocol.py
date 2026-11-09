"""Observed range and partial motion are evidence even without a full cycle."""
import json
import math
from types import SimpleNamespace

import numpy as np
import pytest

from analysis.metrics import METRICS, REPETITION_REFERENCE, add_time_series, detect_repetitions, summarize
from analysis.protocols import COMFORT_FLEXION_PROTOCOL, LEGACY_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL, resolve_protocol
from backend.schemas import AnalysisMetrics


def rows_for(angles, step=.1):
    rows = []
    for i, angle in enumerate(angles):
        raw = {"arm_trunk_angle_deg": angle, "trunk_tilt_deg": 0.0 if angle is not None else None,
               "head_trunk_angle_deg": 10.0 if angle is not None else None, "arm_elevation_deg": angle,
               "elbow_angle_deg": 180.0 if angle is not None else None, "shoulder_rise_ratio": None}
        rows.append({"frame": i, "time_s": i * step, "duration_s": step, "raw": raw,
                     "reasons": {name: [] for name in METRICS}})
    add_time_series(rows)
    return rows


def analyze(angles, step=.1):
    rows = rows_for(angles, step)
    result = summarize(rows, len(rows) * step, protocol=COMFORT_FLEXION_PROTOCOL)
    AnalysisMetrics.model_validate(result["metrics"])
    return result


def cycle(height, count=1):
    one = [height * step / 30 for step in range(31)] + [height * (1 - step / 30) for step in range(1, 31)]
    return [0] * 30 + one * count


@pytest.mark.parametrize("height", [8, 15, 34, 45, 135, 165])
def test_range_has_no_35_degree_floor_or_90_degree_ceiling(height):
    result = analyze(cycle(height, 5))
    assert result["observed_motion"]["max_angle_deg"] == pytest.approx(height)
    assert result["metrics"][REPETITION_REFERENCE]["value"] == pytest.approx(height)
    assert result["observed_motion"]["completed_count"] == 5
    assert result["observed_motion"]["partial_count"] == 0
    assert len(result["repetitions"]) == 5
    assert result["versions"]["metric"] == "upper-body-2d-comfort-raw-v1"


def test_stopping_at_45_retains_range_ascent_and_partial_attempt():
    result = analyze([0] * 30 + list(np.linspace(0, 45, 31)))
    assert result["repetitions"] == []
    assert result["repetition_exclusions"] == []
    assert result["observed_motion"]["max_angle_deg"] == 45
    assert result["metrics"][REPETITION_REFERENCE]["value"] == 45
    assert result["metrics"][REPETITION_REFERENCE]["quality"]["status"] == "caution"
    assert result["attempts"][0]["status"] == "partial"
    assert result["attempts"][0]["reason"] == "recording_ended_before_return"
    assert result["attempts"][0]["ascent"]["mean_velocity_deg_s"] == pytest.approx(15)
    assert result["attempts"][0]["descent"]["valid"] is False
    assert "pain" not in result["attempts"][0]


def test_direct_repetition_helper_uses_comfort_range():
    rows = rows_for(cycle(15, 2))
    assert len(detect_repetitions(rows, protocol=COMFORT_FLEXION_PROTOCOL)) == 2
    assert detect_repetitions(rows, protocol=LEGACY_FLEXION_PROTOCOL) == []


def test_early_stop_before_baseline_does_not_erase_observed_motion():
    result = analyze(list(np.linspace(0, 12, 11)))
    assert result["metrics"][REPETITION_REFERENCE]["baseline"] is None
    assert result["metrics"][REPETITION_REFERENCE]["value"] == 12
    assert result["observed_motion"]["partial_count"] == 1
    assert result["observed_motion"]["max_time_s"] == 1.0
    assert "baseline_missing_or_not_still" in result["observed_motion"]["reasons"]


def test_partial_descent_before_return_is_retained_separately():
    result = analyze([0] * 30 + list(np.linspace(0, 80, 31)) + list(np.linspace(80, 40, 16)))
    assert result["observed_motion"]["max_angle_deg"] == 80
    assert result["observed_motion"]["completed_count"] == 0
    assert result["observed_motion"]["partial_count"] == 1
    assert result["attempts"][0]["descent"]["valid"]
    assert result["attempts"][0]["descent"]["mean_velocity_deg_s"] < 0


def test_tracking_gap_is_not_a_pain_stop_and_never_bridges_phases():
    result = analyze([0] * 30 + list(np.linspace(0, 45, 16)) + [None] * 6 + list(np.linspace(45, 0, 16)))
    assert result["observed_motion"]["max_angle_deg"] == 45
    assert result["repetitions"] == []
    assert result["attempts"][0]["status"] == "partial"
    assert result["attempts"][0]["reason"] == "tracking_gap"
    assert result["attempts"][0]["end_time_s"] < 4.6
    assert result["attempts"][0]["ascent"]["valid"]
    assert not result["attempts"][0]["descent"]["valid"]


def test_timestamp_gap_splits_attempts_without_interpolating_time():
    rows = rows_for([0] * 30 + list(np.linspace(0, 30, 16)) + list(np.linspace(30, 0, 16)))
    for row in rows[46:]:
        row["time_s"] += 1
    result = summarize(rows, rows[-1]["time_s"] + .1, protocol=COMFORT_FLEXION_PROTOCOL)
    assert result["repetitions"] == []
    assert result["attempts"][0]["reason"] == "tracking_gap"


def test_no_detected_person_is_missing_not_zero_but_still_arm_is_observed():
    missing = analyze([None] * 40)
    assert missing["observed_motion"]["max_angle_deg"] is None
    assert missing["observed_motion"]["status"] == "unavailable"
    assert missing["metrics"][REPETITION_REFERENCE]["value"] is None
    stationary = analyze([4.0] * 40)
    assert stationary["observed_motion"]["max_angle_deg"] == 4
    assert stationary["observed_motion"]["excursion_deg"] == 0
    assert stationary["attempts"] == []
    assert stationary["metrics"][REPETITION_REFERENCE]["value"] == 4


def test_single_isolated_landmark_sample_cannot_establish_a_range():
    result = analyze([None] * 10 + [90] + [None] * 10)
    assert result["observed_motion"]["max_angle_deg"] is None
    assert result["observed_motion"]["status"] == "unavailable"


def test_old_protocols_keep_their_original_semantics():
    assert resolve_protocol("shoulder_flexion") == LEGACY_FLEXION_PROTOCOL
    assert resolve_protocol("shoulder_flexion", COMFORT_FLEXION_PROTOCOL) == COMFORT_FLEXION_PROTOCOL
    with pytest.raises(ValueError):
        resolve_protocol("shoulder_abduction", COMFORT_FLEXION_PROTOCOL)
    rows = rows_for([0] * 30 + list(np.linspace(0, 15, 16)))
    for protocol in (LEGACY_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL):
        result = summarize(rows, len(rows) / 10, protocol=protocol)
        assert "observed_motion" not in result
        assert "attempts" not in result
        assert result["metrics"][REPETITION_REFERENCE]["value"] is None


def test_pipeline_saves_partial_attempt_and_peak_even_without_complete_repetition(tmp_path, monkeypatch):
    import analysis.pipeline as pipeline
    from analysis.common import KEYPOINT_NAMES
    from analysis.video_frames import VideoInfo

    angles = [0] * 30 + list(np.linspace(0, 45, 16))
    rows = rows_for(angles)
    frame = np.zeros((400, 400, 3), dtype=np.uint8)
    info = VideoInfo(400, 400, 0, [row["time_s"] for row in rows], [.1] * len(rows), 0)
    monkeypatch.setattr(pipeline, "inspect_video", lambda _: info)
    monkeypatch.setattr(pipeline, "iter_frames", lambda *_: iter((row["frame"], row["time_s"], .1, frame) for row in rows))
    monkeypatch.setattr(pipeline.cv2, "imwrite", lambda *_: True)
    monkeypatch.setattr(pipeline.subprocess, "run", lambda *_args, **_kwargs: SimpleNamespace(stdout=frame.tobytes()))
    values = iter(angles)

    def estimator(_):
        angle = math.radians(next(values))
        points = np.zeros((17, 3))
        for part, (x, y) in {"ear": (100, 60), "shoulder": (100, 100),
                            "elbow": (100 + 60 * math.sin(angle), 100 + 60 * math.cos(angle)),
                            "wrist": (100 + 120 * math.sin(angle), 100 + 120 * math.cos(angle))}.items():
            points[KEYPOINT_NAMES.index(f"right_{part}")] = (x, y, 1)
        return points

    output = tmp_path / "output"
    result = pipeline.analyze_video(tmp_path / "synthetic.mp4", output, "right", "right", estimator=estimator,
                                    capture_protocol=COMFORT_FLEXION_PROTOCOL)
    assert result["observed_motion"]["max_angle_deg"] == pytest.approx(45)
    assert result["representative_peak_frame"] == len(rows) - 1
    assert result["representative_is_completed_rep_peak"] is False
    assert result["representative_series"] == "raw"
    assert len(json.loads((output / "attempts.json").read_text())) == 1
    assert json.loads((output / "repetitions.json").read_text()) == []
    assert "partial_motion_has_no_inferred_pain_cause" in result["limitations"]
