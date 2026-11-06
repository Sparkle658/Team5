"""Front-view abduction contracts: marker-free setup, movement consistency, protocol provenance."""
from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from analysis.pipeline import MOVEMENT_PROTOCOLS, analyze_video
from backend.schemas import AnalysisCreate, CaptureSetup, SessionCreate
from backend.settings import PROTOCOL_VERSIONS, movement_catalog

SETUP = {"side": "left", "facing_direction": "left"}


def test_analysis_and_backend_protocol_tables_agree():
    assert MOVEMENT_PROTOCOLS == PROTOCOL_VERSIONS


def test_catalog_enables_abduction_with_its_protocol():
    abduction = next(item for item in movement_catalog()["movements"] if item["id"] == "shoulder_abduction")
    assert abduction["enabled"] and abduction["protocol_version"] == PROTOCOL_VERSIONS["shoulder_abduction"]


def test_setup_without_movement_is_legacy_side_view_flexion():
    assert CaptureSetup.model_validate(SETUP).movement_id == "shoulder_flexion"


def test_abduction_rejects_thorax_markers():
    with pytest.raises(ValidationError):
        CaptureSetup.model_validate({**SETUP, "movement_id": "shoulder_abduction", "reference_mode": "aruco_pair"})
    assert CaptureSetup.model_validate({**SETUP, "movement_id": "shoulder_abduction"}).reference_mode == "none"


def test_session_movement_must_match_setup_movement():
    base = {"request_id": "r1", "captured_at": datetime(2026, 11, 5, tzinfo=timezone.utc)}
    with pytest.raises(ValidationError):
        SessionCreate.model_validate({**base, "movement_id": "shoulder_abduction", "setup": SETUP})
    session = SessionCreate.model_validate({**base, "movement_id": "shoulder_abduction",
                                            "setup": {**SETUP, "movement_id": "shoulder_abduction"}})
    assert session.setup.movement_id == "shoulder_abduction"


def test_retry_hash_ignores_movement_id_when_old_client_omitted_it():
    # backend.main imports backend.db, which needs fcntl (macOS/Linux only).
    request_value = pytest.importorskip("backend.main").request_value
    old = AnalysisCreate.model_validate({"request_id": "a1", "video_id": "v1", "setup": SETUP})
    assert "movement_id" not in request_value(old)["setup"]
    new = AnalysisCreate.model_validate({"request_id": "a1", "video_id": "v1",
                                         "setup": {**SETUP, "movement_id": "shoulder_flexion"}})
    assert request_value(new)["setup"]["movement_id"] == "shoulder_flexion"


def test_pipeline_rejects_markers_and_unknown_movements_before_reading_video(tmp_path):
    with pytest.raises(ValueError):
        analyze_video(tmp_path / "missing.mp4", tmp_path, "left", "left", reference_mode="aruco_pair",
                      movement_id="shoulder_abduction")
    with pytest.raises(ValueError):
        analyze_video(tmp_path / "missing.mp4", tmp_path, "left", "left", movement_id="neck_rotation")
