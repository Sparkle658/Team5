"""Raised-baseline repetitions and protocol provenance without a model download."""
import copy
import csv
import io
import json
import math
from types import SimpleNamespace

import numpy as np
import pytest
from pydantic import ValidationError

from analysis.metrics import METRICS, REPETITION_REFERENCE, add_time_series, summarize
from analysis.protocols import LEGACY_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL, resolve_protocol
from backend.reports import _baseline_description, comparison_key, export_csv
from backend.schemas import CaptureSetup


def raised_rows(count=5, height=90.0, incomplete=False):
    # 10 Hz, with no dwell after the final ascent: it still finishes a full cycle.
    angles = [height] * 30
    cycle = [height * (1 - step / 15) for step in range(16)] + [height * step / 15 for step in range(1, 16)]
    angles += cycle * count
    if incomplete:
        angles += cycle[:23]
    rows = []
    for i, angle in enumerate(angles):
        values = {"arm_trunk_angle_deg": angle, "trunk_tilt_deg": 0.0,
                  "head_trunk_angle_deg": 10.0, "arm_elevation_deg": angle,
                  "elbow_angle_deg": 180.0, "shoulder_rise_ratio": 0.0}
        rows.append({"frame": i, "time_s": i / 10, "duration_s": .1,
                     "raw": values, "smooth": dict(values), "reasons": {name: [] for name in METRICS}})
    return rows


def result(rows):
    return summarize(rows, rows[-1]["time_s"] + .1, protocol=RAISED_FLEXION_PROTOCOL)


def test_five_cycles_exclude_hold_and_include_last_ascent_with_causal_smoothing():
    rows = raised_rows()
    add_time_series(rows)
    measured = result(rows)
    assert len(measured["repetitions"]) == 5
    assert measured["repetition_exclusions"] == []
    assert all(rep["start_time_s"] >= 3 for rep in measured["repetitions"])
    assert measured["repetitions"][-1]["end_frame"] == rows[-1]["frame"]
    assert measured["versions"]["protocol"] == RAISED_FLEXION_PROTOCOL
    assert measured["baseline_reference"]["pose"] == "raised_arm"
    assert measured["metrics"][REPETITION_REFERENCE]["baseline"] == 90
    assert measured["metrics"][REPETITION_REFERENCE]["value"] == 90
    assert measured["metrics"][REPETITION_REFERENCE]["change"] == 0
    assert measured["metric_series"] == "raw"
    assert measured["versions"]["metric"] == "upper-body-2d-raised-raw-v1"
    for phase in measured["dynamics"]["repetitions"]:
        assert phase["descent"]["mean_velocity_deg_s"] == pytest.approx(-60)
        assert phase["ascent"]["mean_velocity_deg_s"] == pytest.approx(60)
        assert phase["ascent"]["mean_speed_deg_s"] == pytest.approx(60)


@pytest.mark.parametrize("height", [35, 50, 70])
def test_return_to_observed_height_counts_without_reaching_90(height):
    measured = result(raised_rows(height=height))
    assert len(measured["repetitions"]) == 5
    assert measured["metrics"][REPETITION_REFERENCE]["baseline"] == height
    assert measured["metrics"][REPETITION_REFERENCE]["change"] == 0


def test_incomplete_final_cycle_is_excluded():
    measured = result(raised_rows(count=4, incomplete=True))
    assert len(measured["repetitions"]) == 4
    assert measured["repetition_exclusions"][-1]["reason"] == "incomplete_repetition"


def test_tracking_loss_does_not_join_two_halves_into_a_cycle():
    rows = raised_rows(count=2)
    for row in rows[40:46]:
        row["raw"][REPETITION_REFERENCE] = None
        row["smooth"][REPETITION_REFERENCE] = None
    measured = result(rows)
    assert len(measured["repetitions"]) == 1
    assert measured["repetitions"][0]["start_time_s"] >= 6
    assert measured["repetition_exclusions"][0]["reason"] == "tracking_gap_at_least_0.5_seconds"


def test_arm_never_lowered_and_invalid_initial_hold_are_not_completed():
    rows = raised_rows(count=1)
    for row in rows[30:]:
        row["raw"][REPETITION_REFERENCE] = max(40, row["raw"][REPETITION_REFERENCE])
        row["smooth"][REPETITION_REFERENCE] = row["raw"][REPETITION_REFERENCE]
    measured = result(rows)
    assert measured["repetitions"] == []
    assert measured["repetition_exclusions"][0]["reason"] == "lowered_position_not_reached"
    rows = raised_rows(count=1)
    for row in rows[:10]:
        row["raw"][REPETITION_REFERENCE] = None
        row["smooth"][REPETITION_REFERENCE] = None
    measured = result(rows)
    assert measured["repetitions"] == []
    assert measured["repetition_exclusions"][0]["reason"] == "raised_baseline_missing_or_not_still"


def test_isolated_low_sample_cannot_complete_a_cycle_that_never_lowered():
    rows = raised_rows(count=1)
    for row in rows[30:]:
        row["raw"][REPETITION_REFERENCE] = max(40, row["raw"][REPETITION_REFERENCE])
    rows[45]["raw"][REPETITION_REFERENCE] = 0
    add_time_series(rows)
    measured = result(rows)
    assert measured["repetitions"] == []
    assert measured["repetition_exclusions"][0]["reason"] == "lowered_position_not_reached"


def test_isolated_high_spike_cannot_complete_a_partial_return():
    rows = raised_rows(count=0, incomplete=True)
    # The final real trajectory only reaches 42 degrees, with one false 90.
    rows[-2]["raw"][REPETITION_REFERENCE] = 90
    add_time_series(rows)
    measured = result(rows)
    assert measured["repetitions"] == []
    assert measured["repetition_exclusions"][-1]["reason"] == "incomplete_repetition"


def test_legacy_is_default_and_new_protocol_is_explicit_flexion_only():
    setup = CaptureSetup(side="right", facing_direction="right")
    assert setup.capture_protocol is None
    assert resolve_protocol("shoulder_flexion") == LEGACY_FLEXION_PROTOCOL
    assert resolve_protocol("shoulder_flexion", RAISED_FLEXION_PROTOCOL) == RAISED_FLEXION_PROTOCOL
    with pytest.raises(ValidationError):
        CaptureSetup(side="right", facing_direction="right", movement_id="shoulder_abduction", capture_protocol=RAISED_FLEXION_PROTOCOL)
    with pytest.raises(ValueError):
        resolve_protocol("shoulder_abduction", RAISED_FLEXION_PROTOCOL)
    old = summarize(raised_rows(count=1), 6.1)
    assert old["versions"]["protocol"] == LEGACY_FLEXION_PROTOCOL
    assert "baseline_reference" not in old


def test_reports_and_comparisons_separate_raised_and_down_baselines():
    old = {"id": "old", "participant_id": "one", "movement_id": "shoulder_flexion", "captured_at": "2026-11-07",
           "setup": {"side": "right", "facing_direction": "right"}, "protocol_version": LEGACY_FLEXION_PROTOCOL}
    new = copy.deepcopy(old)
    new.update(id="new", protocol_version=RAISED_FLEXION_PROTOCOL)
    new["setup"]["capture_protocol"] = RAISED_FLEXION_PROTOCOL
    new["analysis"] = {"result": result(raised_rows())}
    assert comparison_key(old) != comparison_key(new)
    assert "팔을 올린 자세" in _baseline_description(new)
    assert "팔을 내린 자세" in _baseline_description(old)
    records = list(csv.DictReader(io.StringIO(export_csv([old, new]).decode("utf-8-sig"))))
    newer = next(row for row in records if row["session_id"] == "new")
    assert newer["protocol_version"] == RAISED_FLEXION_PROTOCOL
    assert "raised_arm" in newer["baseline_reference"]


def test_pipeline_writes_raised_protocol_and_uses_observed_trajectories(tmp_path, monkeypatch):
    import analysis.pipeline as pipeline
    from analysis.common import KEYPOINT_NAMES
    from analysis.video_frames import VideoInfo

    rows = raised_rows()
    frame = np.zeros((400, 400, 3), dtype=np.uint8)
    info = VideoInfo(400, 400, 0, [row["time_s"] for row in rows], [.1] * len(rows), 0)
    monkeypatch.setattr(pipeline, "inspect_video", lambda _: info)
    monkeypatch.setattr(pipeline, "iter_frames", lambda *_: iter((row["frame"], row["time_s"], .1, frame) for row in rows))
    monkeypatch.setattr(pipeline.cv2, "imwrite", lambda *_: True)
    monkeypatch.setattr(pipeline.subprocess, "run", lambda *_args, **_kwargs: SimpleNamespace(stdout=frame.tobytes()))
    angles = iter(row["raw"][REPETITION_REFERENCE] for row in rows)

    def estimator(_):
        angle = math.radians(next(angles))
        points = np.zeros((17, 3))
        coordinates = {"ear": (100, 60), "shoulder": (100, 100),
                       "elbow": (100 + 60 * math.sin(angle), 100 + 60 * math.cos(angle)),
                       "wrist": (100 + 120 * math.sin(angle), 100 + 120 * math.cos(angle))}
        for part, (x, y) in coordinates.items():
            points[KEYPOINT_NAMES.index(f"right_{part}")] = (x, y, 1)
        return points

    output = tmp_path / "output"
    measured = pipeline.analyze_video(tmp_path / "synthetic.mp4", output, "right", "right", estimator=estimator,
                                     capture_protocol=RAISED_FLEXION_PROTOCOL)
    assert len(measured["repetitions"]) == 5
    assert measured["marker_baseline"]["pose"] == "raised_arm"
    assert measured["representative_series"] == "raw"
    assert "raw_landmark_jitter_affects_peak_and_speed" in measured["limitations"]
    saved = json.loads((output / "result.json").read_text())
    assert saved["versions"]["protocol"] == RAISED_FLEXION_PROTOCOL
    assert saved["baseline_reference"]["pose"] == "raised_arm"
    assert json.loads((output / "repetitions.json").read_text())[-1]["rep_no"] == 5
