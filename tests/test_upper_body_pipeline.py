"""Exported arm measurements do not require reference objects or lower-body points."""
import csv
import json

import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis.protocols import COMFORT_FLEXION_PROTOCOL


def keypoints():
    points = np.zeros((17, 3))
    points[11:] = np.nan
    points[KEYPOINT_NAMES.index("right_shoulder")] = (100, 100, 1)
    points[KEYPOINT_NAMES.index("right_elbow")] = (160, 100, 1)
    points[KEYPOINT_NAMES.index("right_wrist")] = (220, 100, 1)
    points[KEYPOINT_NAMES.index("right_ear")] = (110, 60, 1)
    return points


@pytest.mark.parametrize("movement,protocol", [("shoulder_flexion", COMFORT_FLEXION_PROTOCOL),
                                               ("shoulder_abduction", None)])
def test_pipeline_exports_camera_angles_and_upper_body_only(tmp_path, monkeypatch, movement, protocol):
    import analysis.pipeline as pipeline
    from analysis.video_frames import VideoInfo

    info = VideoInfo(300, 300, 0, [0.0, 0.1, 0.2], [0.1, 0.1, 0.1], 0)
    monkeypatch.setattr(pipeline, "inspect_video", lambda _: info)
    monkeypatch.setattr(pipeline, "iter_frames", lambda *_: iter((i, t, 0.1, np.zeros((300, 300, 3), dtype=np.uint8)) for i, t in enumerate(info.timestamps)))
    monkeypatch.setattr(pipeline.cv2, "imwrite", lambda *_: True)
    # Representative extraction can fail without changing measured coordinates.
    monkeypatch.setattr(pipeline.subprocess, "run", lambda *_a, **_kw: (_ for _ in ()).throw(ValueError("no decoder")))
    output = tmp_path / "result"
    result = pipeline.analyze_video(tmp_path / "source.mp4", output, "right", "right", estimator=lambda _: keypoints(),
                                    movement_id=movement, capture_protocol=protocol)
    assert result["reference_mode"] == "none"
    assert set(result["metrics"]) == {"arm_elevation_deg", "elbow_angle_deg"}
    if protocol == COMFORT_FLEXION_PROTOCOL:
        assert result["metrics"]["arm_elevation_deg"]["value"] == pytest.approx(90)
        assert result["metrics"]["elbow_angle_deg"]["value"] == pytest.approx(180)
    else:
        assert result["representative_peak_frame"] is None
        assert not result["representative_is_completed_rep_peak"]
    with (output / "keypoints.csv").open(encoding="utf-8-sig") as handle:
        names = {row["keypoint"] for row in csv.DictReader(handle)}
    assert names == set(KEYPOINT_NAMES[:11])
    with (output / "frames.csv").open(encoding="utf-8-sig") as handle:
        rows = list(csv.DictReader(handle))
    assert float(rows[0]["arm_elevation_deg_raw"]) == pytest.approx(90)
    assert float(rows[0]["elbow_angle_deg_raw"]) == pytest.approx(180)
    assert rows[0]["arm_elevation_deg_velocity_raw_deg_s"] == ""
    assert "arm_trunk_angle_deg_raw" not in rows[0]
    assert "markers" not in result["artifacts"]
    assert not (output / "markers.csv").exists()
    saved = json.loads((output / "result.json").read_text())
    assert "marker_baseline" not in saved
    assert saved["metrics"] == result["metrics"]
