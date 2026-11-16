"""Public response contract cases, prepared for explicit user-run pytest."""

import pytest
from pydantic import ValidationError

from backend.schemas import AnalysisMetrics, AnalysisResultResponse, CaptureSetup, MetricResult, MovementCatalogResponse, VideoResponse
from backend.settings import movement_catalog


def test_catalog_contains_enabled_movements_without_unsupported_placeholders():
    source = movement_catalog()
    output = MovementCatalogResponse.model_validate(source).model_dump(exclude_unset=True)
    assert output == source
    assert all(item["enabled"] for item in output["movements"])
    assert {item["id"] for item in output["movements"]} == {
        "shoulder_flexion", "shoulder_abduction", "shoulder_external_rotation",
    }
    # Optional metadata remains optional for future/old catalog responses.
    minimal = MovementCatalogResponse.model_validate({**source, "movements": [
        {"id": "shoulder_flexion", "name": "팔 앞으로 들기", "enabled": True},
    ]}).model_dump(exclude_unset=True)
    assert "instructions" not in minimal["movements"][0]


def test_video_response_rejects_storage_paths_and_keeps_optional_fields_absent():
    source = {
        "id": "video-1", "original_filename": "팔 들기.mp4", "duration_seconds": 10,
        "width": 1080, "height": 1920, "rotation": 0, "size_bytes": 100,
        "playback_url": "/videos/video-1/playback", "thumbnail_url": "/videos/video-1/thumbnail",
    }
    output = VideoResponse.model_validate(source).model_dump(exclude_unset=True)
    assert output == source
    assert "codec" not in output
    with pytest.raises(ValidationError):
        VideoResponse.model_validate({**source, "original_file": "/private/video.mp4"})


def test_analysis_response_keeps_provenance_but_validates_metrics():
    metric = {
        "value": None, "baseline": None, "change": None, "unit": "deg",
        "quality": {
            "status": "unavailable", "valid_duration_ratio": 0, "valid_rep_count": 0,
            "longest_missing_seconds": 3, "reasons": ["person_missing"],
            "baseline_valid": False, "validation_status": "unvalidated",
        },
    }
    source = {
        "metrics": {name: metric for name in ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg")},
        "versions": {"model": "rtmpose-l-body7-384-v1", "metric": "2d-angles-v1"},
        "repetitions": [], "processing_seconds": 1.5,
        "artifacts": {"frames": "frames.csv"}, "packages": {"rtmlib": "0.0.14"},
        "representative_peak_frame": None, "limitations": ["2d_projection_only"],
    }
    output = AnalysisResultResponse.model_validate(source).model_dump(exclude_unset=True)
    assert output == source
    invalid = {**source, "metrics": {**source["metrics"], "trunk_tilt_deg": {**metric, "value": float("nan")}}}
    with pytest.raises(ValidationError):
        AnalysisResultResponse.model_validate(invalid)


def test_upper_body_reference_is_explicit_and_ratio_is_not_an_angle():
    assert CaptureSetup(side="left", facing_direction="right").reference_mode == "none"
    with pytest.raises(ValidationError):
        CaptureSetup(side="left", facing_direction="right", reference_mode="inferred_hip")
    metric = MetricResult(value=0.125, baseline=0, change=0.125, unit="ratio", quality={
        "status": "caution", "valid_duration_ratio": 0.8, "valid_rep_count": 2,
        "longest_missing_seconds": 0.2, "reasons": [], "baseline_valid": True,
    })
    assert metric.model_dump()["unit"] == "ratio"
    assert metric.value == 0.125


def test_current_metrics_do_not_require_retired_measurements():
    unavailable = {"value": None, "baseline": None, "change": None,
                   "quality": {"status": "unavailable", "valid_duration_ratio": 0, "valid_rep_count": 0,
                               "longest_missing_seconds": 3, "reasons": ["person_missing"], "baseline_valid": False}}
    current = {"arm_elevation_deg": unavailable, "elbow_angle_deg": unavailable}
    assert AnalysisMetrics.model_validate(current).model_dump(exclude_unset=True) == current
    external_rotation = {"external_rotation_deg": unavailable}
    assert AnalysisMetrics.model_validate(external_rotation).model_dump(exclude_unset=True) == external_rotation
    for invalid in ({}, {"arm_elevation_deg": None}):
        with pytest.raises(ValidationError):
            AnalysisMetrics.model_validate(invalid)
