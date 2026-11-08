"""Video-review pain events retain patient timing and server-derived evidence."""
import csv
import io
import json

import pytest
from fastapi.testclient import TestClient

from analysis.metrics import summarize
from backend import db
from backend.main import create_app
from backend.pain_events import angle_at
from backend.reports import _baseline_description, _pain_onset_description, _representative_image, export_csv, export_pdf


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path)) as value:
        registered = value.post("/auth/register", json={"email": "pain-review@example.com", "nickname": "통증 시점",
                                                       "password": "test pain review password"})
        assert registered.status_code == 201
        value.headers["Authorization"] = f"Bearer {registered.json()['token']}"
        yield value


def seed_analysis(client, analysis_id="analysis-pain", status="completed"):
    owner = client.get("/auth/me").json()["id"]
    setup = {"side": "right", "facing_direction": "right", "movement_id": "shoulder_flexion"}
    video_id = f"video-{analysis_id}"
    storage = client.app.state.data_dir
    with db.transaction(storage) as connection:
        connection.execute("INSERT INTO videos (id,request_id,request_hash,metadata,created_at,owner_user_id) VALUES (?,?,?,?,?,?)",
                           (video_id, video_id, "hash", db.encode({"original_filename": "pain-review.mp4", "original_file": "original.mp4",
                            "duration_seconds": 8, "width": 360, "height": 640, "rotation": 0, "size_bytes": 100,
                            "pain_timeline_verified": True}), db.now(), owner))
        connection.execute("""INSERT INTO analyses
            (id,request_id,request_hash,video_id,setup,status,progress,result,error,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)""", (analysis_id, analysis_id, "hash", video_id, db.encode(setup), status,
            1 if status == "completed" else 0, db.encode(summarize([], 8)) if status == "completed" else None, None, db.now(), db.now()))
    output = storage / "analyses" / analysis_id
    output.mkdir(parents=True)
    (output / "frames.csv").write_text("frame,time_s,arm_elevation_deg_raw,arm_elevation_deg_reasons\n"
                                     "0,0,0,\n1,0.1,,elbow_missing_or_occluded\n2,1,45,\n3,1.1,46,tracking_lost\n", encoding="utf-8")
    return {"request_id": f"save-{analysis_id}", "captured_at": "2026-11-07", "movement_id": "shoulder_flexion",
            "setup": setup, "video_id": video_id, "analysis_id": analysis_id, "symptoms": {}}


def event(payload, time_s=1):
    return {"video_id": payload["video_id"], "time_s": time_s, "source": "video_review", "reported_at": "2026-11-07T08:00:00Z"}


def test_reviewed_time_and_zero_angle_roundtrip_without_client_angle(client):
    payload = seed_analysis(client)
    payload["symptoms"]["pain_onset"] = event(payload, 0)
    response = client.post("/sessions", json=payload)
    assert response.status_code == 201, response.text
    stored = response.json()
    assert stored["symptoms"]["pain_onset"]["time_s"] == 0
    assert stored["symptoms"]["pain_onset"]["reported_at"] == "2026-11-07T17:00:00+09:00"
    assert "angle_deg" not in stored["symptoms"]["pain_onset"]
    assert stored["pain_onset_observation"]["angle_deg"] == 0
    assert stored["pain_onset_observation"]["status"] == "available"
    assert client.post("/sessions", json=payload).json()["id"] == stored["id"]
    assert client.get(f"/sessions/{stored['id']}").json()["pain_onset_observation"]["angle_deg"] == 0


def test_angle_lookup_uses_nearest_frame_but_does_not_fill_missing_or_gap(client):
    payload = seed_analysis(client)
    route = f"/analyses/{payload['analysis_id']}/angle-at"
    good = client.get(route, params={"time_s": 1.02})
    assert good.status_code == 200
    assert good.json()["angle_deg"] == 45
    assert good.json()["frame_time_s"] == 1
    assert good.json()["time_s"] == 1.02
    assert "no-store" in good.headers["cache-control"]
    missing = client.get(route, params={"time_s": .1}).json()
    assert missing["angle_deg"] is None and missing["reason"] == "landmark_unreliable_or_missing"
    uncertain = client.get(route, params={"time_s": 1.1}).json()
    assert uncertain["angle_deg"] is None
    gap = client.get(route, params={"time_s": .55}).json()
    assert gap["angle_deg"] is None and gap["reason"] == "no_nearby_frame"


def test_angle_endpoint_requires_owner_and_bounds(client):
    payload = seed_analysis(client)
    route = f"/analyses/{payload['analysis_id']}/angle-at"
    for value in (-1, 8.01, "NaN", "inf", "bad"):
        assert client.get(route, params={"time_s": value}).status_code == 422
    old_token = client.headers.pop("Authorization")
    assert client.get(route, params={"time_s": 1}).status_code == 401
    second = client.post("/auth/register", json={"email": "other-pain@example.com", "nickname": "다른 회원", "password": "other pain review password"})
    client.headers["Authorization"] = f"Bearer {second.json()['token']}"
    assert client.get(route, params={"time_s": 1}).status_code == 404
    client.headers["Authorization"] = old_token


def test_legacy_unverified_video_preserves_event_but_does_not_link_an_angle(client):
    payload = seed_analysis(client)
    with db.transaction(client.app.state.data_dir) as connection:
        row = connection.execute("SELECT metadata FROM videos WHERE id=?", (payload["video_id"],)).fetchone()
        metadata = json.loads(row["metadata"])
        metadata.pop("pain_timeline_verified")
        connection.execute("UPDATE videos SET metadata=? WHERE id=?", (db.encode(metadata), payload["video_id"]))
    payload["symptoms"]["pain_onset"] = event(payload, 1)
    saved = client.post("/sessions", json=payload)
    assert saved.status_code == 201, saved.text
    record = saved.json()
    assert record["symptoms"]["pain_onset"]["time_s"] == 1
    assert record["pain_onset_observation"]["angle_deg"] is None
    assert record["pain_onset_observation"]["reason"] == "video_timeline_unverified"
    queried = client.get(f"/analyses/{payload['analysis_id']}/angle-at", params={"time_s": 1}).json()
    assert queried["angle_deg"] is None
    assert queried["reason"] == "video_timeline_unverified"
    assert client.post("/sessions", json=payload).json()["id"] == record["id"]


@pytest.mark.parametrize("change", [
    {"video_id": "different-video"}, {"time_s": 8.01}, {"time_s": True}, {"time_s": "1"},
    {"angle_deg": 45}, {"source": "camera_inferred"}, {"reported_at": "2026-11-07T08:00:00"},
])
def test_invalid_or_client_fabricated_pain_event_rejected(client, change):
    payload = seed_analysis(client)
    payload["symptoms"]["pain_onset"] = {**event(payload), **change}
    assert client.post("/sessions", json=payload).status_code == 422


def test_event_requires_selected_video_and_can_be_saved_before_analysis(client):
    payload = seed_analysis(client, status="queued")
    payload["symptoms"]["pain_onset"] = event(payload)
    saved = client.post("/sessions", json=payload)
    assert saved.status_code == 201, saved.text
    assert saved.json()["pain_onset_observation"]["angle_deg"] is None
    assert saved.json()["pain_onset_observation"]["reason"] == "analysis_pending"
    payload.update(request_id="no-video", video_id=None, analysis_id=None)
    assert client.post("/sessions", json=payload).status_code == 422


def test_patch_changes_review_time_but_validates_same_video_and_can_clear(client):
    payload = seed_analysis(client)
    saved = client.post("/sessions", json=payload).json()
    route = f"/sessions/{saved['id']}"
    updated = client.patch(route, json={"symptoms": {"pain_onset": event(payload)}})
    assert updated.status_code == 200, updated.text
    assert updated.json()["pain_onset_observation"]["angle_deg"] == 45
    assert client.patch(route, json={"symptoms": {"pain_onset": event(payload, 9)}}).status_code == 422
    assert client.patch(route, json={"symptoms": {"pain_onset": event(payload), "pain_phases": ["none"]}}).status_code == 422
    cleared = client.patch(route, json={"symptoms": {"pain_onset": None}})
    assert cleared.status_code == 200
    assert cleared.json().get("pain_onset_observation") is None


def test_pain_onset_report_keeps_time_if_angle_missing(client):
    payload = seed_analysis(client)
    payload["symptoms"]["pain_onset"] = event(payload, .55)
    record = client.post("/sessions", json=payload).json()
    exported = list(csv.DictReader(io.StringIO(export_csv([record]).decode("utf-8-sig"))))[0]
    assert '"time_s": 0.55' in exported["pain_onset"]
    assert '"angle_deg": null' in exported["pain_onset_observation"]
    assert "영상 0.55초" in _pain_onset_description(record)
    assert "각도 측정 불가" in _pain_onset_description(record)
    assert "회상해 선택" in _pain_onset_description(record)
    assert export_pdf([record], client.app.state.data_dir).startswith(b"%PDF")


def test_comfort_protocol_report_keeps_partial_motion_separate_from_completed(client):
    payload = seed_analysis(client)
    payload["analysis_id"] = None
    payload["setup"]["capture_protocol"] = "upper-body-side-comfort-v1"
    saved = client.post("/sessions", json=payload)
    assert saved.status_code == 201, saved.text
    record = saved.json()
    assert record["protocol_version"] == "upper-body-side-comfort-v1"
    result = summarize([], 8)
    result["versions"].update(protocol="upper-body-side-comfort-v1", metric="upper-body-2d-comfort-raw-v1")
    result["observed_motion"] = {"max_angle_deg": 15, "max_time_s": 1.5, "completed_count": 0, "partial_count": 1}
    result["attempts"] = [{"attempt_no": 1, "status": "partial", "reason": "recording_ended_before_return",
                           "start_time_s": .1, "end_time_s": 1.5, "peak_angle_deg": 15, "peak_time_s": 1.5}]
    record["analysis"] = {"id": "comfort-analysis", "status": "completed", "result": result}
    assert "편안한 자세" in _baseline_description(record)
    assert "보존" in _baseline_description(record)
    exported = list(csv.DictReader(io.StringIO(export_csv([record]).decode("utf-8-sig"))))[0]
    assert exported["observed_max_angle_deg"] == "15"
    assert exported["observed_completed_count"] == "0"
    assert exported["observed_partial_count"] == "1"
    assert '"status": "partial"' in exported["movement_attempts"]
    assert export_pdf([record], client.app.state.data_dir).startswith(b"%PDF")


def test_partial_maximum_frame_is_not_described_as_completed_repetition(tmp_path):
    artifact = tmp_path / "analyses" / "partial-analysis" / "representative.jpg"
    artifact.parent.mkdir(parents=True)
    artifact.write_bytes(b"image content")
    record = {"analysis": {"id": "partial-analysis", "status": "completed", "result": {
        "versions": {"metric": "upper-body-2d-comfort-raw-v1"},
        "representative_peak_frame": 40, "representative_is_completed_rep_peak": False,
    }}}
    image, caption = _representative_image(tmp_path, record)
    assert image == artifact
    assert "부분 동작 포함" in caption
    assert "유효 반복" not in caption


def test_oversized_or_path_escaped_analysis_frame_file_is_not_read(tmp_path):
    path = tmp_path / "analyses" / "oversized"
    path.mkdir(parents=True)
    with (path / "frames.csv").open("wb") as handle:
        handle.truncate(32 * 1024 * 1024 + 1)
    assert angle_at(tmp_path, {"id": "oversized", "status": "completed"}, 0)["reason"] == "frame_data_too_large"
    assert angle_at(tmp_path, {"id": "../../elsewhere", "status": "completed"}, 0)["angle_deg"] is None
