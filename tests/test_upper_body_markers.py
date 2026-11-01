"""Upper-body reference association and exported-data regression cases; not auto-run."""
import csv

import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis.markers import validate_pair


def keypoints():
    points = np.zeros((17, 3))
    points[11:] = np.nan
    points[KEYPOINT_NAMES.index("right_shoulder")] = (100, 100, 1)
    points[KEYPOINT_NAMES.index("right_elbow")] = (160, 100, 1)
    points[KEYPOINT_NAMES.index("right_wrist")] = (220, 100, 1)
    points[KEYPOINT_NAMES.index("right_ear")] = (110, 60, 1)
    return points


def square(x, y):
    return np.array([[[x - 5, y - 5], [x + 5, y - 5], [x + 5, y + 5], [x - 5, y + 5]]], dtype=float)


def test_marker_pair_associates_with_selected_upper_body_without_lower_body():
    result = validate_pair([square(100, 130), square(100, 190)], np.array([[0], [1]]), keypoints(), "right", 300, 300, [30, 30, 250, 250])
    assert result["status"] == "available"
    assert result["separation_px"] == pytest.approx(60)
    assert result["upward"] == pytest.approx([0, -1])


@pytest.mark.parametrize("corners,ids,reason", [
    ([square(100, 130)], [[0]], "marker_pair_missing"),
    ([square(100, 130), square(100, 190), square(110, 130)], [[0], [1], [0]], "marker_duplicate_id"),
    ([square(100, 190), square(100, 130)], [[0], [1]], "marker_pair_reversed"),
    ([square(100, 130), square(100, 135)], [[0], [1]], "marker_pair_degenerate"),
    ([square(280, 130), square(280, 190)], [[0], [1]], "marker_outside_selected_thorax_region"),
])
def test_invalid_marker_pair_is_missing_reference(corners, ids, reason):
    result = validate_pair(corners, np.array(ids), keypoints(), "right", 300, 300)
    assert result["status"] == "unavailable"
    assert result["reason"] == reason
    assert result["upward"] is None


def test_marker_cannot_bind_without_selected_person_or_outside_person_box():
    corners, ids = [square(100, 130), square(100, 190)], np.array([[0], [1]])
    assert validate_pair(corners, ids, None, "right", 300, 300)["reason"] == "marker_person_reference_missing"
    result = validate_pair(corners, ids, keypoints(), "right", 300, 300, [50, 40, 250, 170])
    assert result["reason"] == "marker_outside_selected_person"


def test_pipeline_never_detects_markers_without_opt_in_and_exports_upper_body_only(tmp_path, monkeypatch):
    import analysis.pipeline as pipeline
    from analysis.video_frames import VideoInfo

    info = VideoInfo(300, 300, 0, [0.0, 0.1, 0.2], [0.1, 0.1, 0.1], 0)
    monkeypatch.setattr(pipeline, "inspect_video", lambda _: info)
    monkeypatch.setattr(pipeline, "iter_frames", lambda *_: iter((i, t, 0.1, np.zeros((300, 300, 3), dtype=np.uint8)) for i, t in enumerate(info.timestamps)))
    monkeypatch.setattr(pipeline.cv2, "imwrite", lambda *_: True)

    def forbidden_tracker(*_):
        raise AssertionError("Marker tracking must be explicitly selected")

    monkeypatch.setattr(pipeline, "ThoraxMarkerTracker", forbidden_tracker)
    result = pipeline.analyze_video(tmp_path / "source.mp4", tmp_path / "result", "right", "right", estimator=lambda _: keypoints())
    assert result["reference_mode"] == "none"
    assert result["metrics"]["arm_trunk_angle_deg"]["value"] is None
    assert result["representative_peak_frame"] is None
    assert not result["representative_is_completed_rep_peak"]
    with (tmp_path / "result" / "keypoints.csv").open(encoding="utf-8-sig") as handle:
        names = {row["keypoint"] for row in csv.DictReader(handle)}
    assert names == set(KEYPOINT_NAMES[:11])
    with (tmp_path / "result" / "frames.csv").open(encoding="utf-8-sig") as handle:
        rows = list(csv.DictReader(handle))
    assert "arm_elevation_deg_velocity_raw_deg_s" in rows[0]
    assert rows[0]["arm_elevation_deg_velocity_raw_deg_s"] == ""
    assert (tmp_path / "result" / "markers.csv").exists()
