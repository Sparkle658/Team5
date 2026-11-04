"""Offline API regression cases. Run explicitly with pytest; no models/network needed."""
import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend import db
from backend.main import create_app
from backend.worker import claim, recover_interrupted


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path)) as value:
        registered = value.post("/auth/register", json={
            "email": "recording@example.com", "nickname": "기록 테스트",
            "password": "recording test password 123",
        })
        assert registered.status_code == 201
        value.headers["Authorization"] = f"Bearer {registered.json()['token']}"
        yield value


def session_payload(**changes):
    return {"request_id": "save-1", "captured_at": "2026-10-31T09:00:00+09:00",
            "setup": {"side": "right", "facing_direction": "left"},
            "symptoms": {"pain_before": 0, "pain_during": None, "notes": "분석 없이도 보존"}, **changes}


def seed_video(client, video_id="video-1"):
    directory = client.app.state.data_dir
    owner = client.get("/auth/me").json()["id"]
    with db.transaction(directory) as connection:
        connection.execute("INSERT INTO videos (id,request_id,request_hash,metadata,created_at,owner_user_id) VALUES (?,?,?,?,?,?)",
                           (video_id, video_id, "hash", db.encode({"original_filename": "팔 들기.mp4",
                            "original_file": "original.mp4", "duration_seconds": 12,
                            "width": 1080, "height": 1920, "rotation": 0, "size_bytes": 100}), db.now(), owner))
    return video_id


def test_symptom_only_persists_and_retry_is_idempotent(client):
    payload = session_payload()
    first = client.post("/sessions", json=payload)
    assert first.status_code == 201
    assert client.post("/sessions", json=payload).json()["id"] == first.json()["id"]
    assert client.get("/sessions").json()["total"] == 1
    restored = client.get(f"/sessions/{first.json()['id']}").json()
    assert restored["symptoms"]["pain_before"] == 0
    assert restored["symptoms"]["pain_during"] is None
    assert restored["analysis"] is None
    assert restored["symptoms"]["notes"] == "분석 없이도 보존"
    with TestClient(create_app(client.app.state.data_dir)) as restarted:
        restarted.headers["Authorization"] = client.headers["Authorization"]
        assert restarted.get(f"/sessions/{restored['id']}").status_code == 200


def test_same_request_different_payload_conflicts(client):
    payload = session_payload()
    client.post("/sessions", json=payload)
    payload["symptoms"]["notes"] = "다른 내용"
    assert client.post("/sessions", json=payload).status_code == 409
    assert client.get("/sessions").json()["total"] == 1


@pytest.mark.parametrize("pain", [-1, 11, True, 1.5, "3"])
def test_pain_validation(client, pain):
    assert client.post("/sessions", json=session_payload(symptoms={"pain_before": pain})).status_code == 422


def test_capture_date_requires_timezone(client):
    assert client.post("/sessions", json=session_payload(captured_at="2026-10-31T09:00:00")).status_code == 422


def test_analysis_link_must_match_video_and_setup(client):
    video = seed_video(client)
    seed_video(client, "video-2")
    setup = {"side": "right", "facing_direction": "left"}
    analysis = client.post("/analyses", json={"request_id": "analyze-1", "video_id": video, "setup": setup}).json()
    assert client.post("/sessions", json=session_payload(video_id="video-2", analysis_id=analysis["id"])).status_code == 409
    assert client.post("/sessions", json=session_payload(video_id=video, analysis_id=analysis["id"],
                        setup={"side": "left", "facing_direction": "left"})).status_code == 409


def test_reference_mode_persists_and_cannot_be_changed_on_same_analysis(client):
    video = seed_video(client)
    setup = {"side": "right", "facing_direction": "left", "reference_mode": "aruco_pair"}
    payload = {"request_id": "upper-body", "video_id": video, "setup": setup}
    created = client.post("/analyses", json=payload)
    assert created.status_code == 202
    assert created.json()["setup"]["reference_mode"] == "aruco_pair"
    assert client.post("/analyses", json=payload).json()["id"] == created.json()["id"]
    different = {**payload, "setup": {**setup, "reference_mode": "none"}}
    assert client.post("/analyses", json=different).status_code == 409
    assert client.post("/sessions", json=session_payload(
        video_id=video, analysis_id=created.json()["id"])).status_code == 409
    saved = client.post("/sessions", json=session_payload(
        setup=setup, video_id=video, analysis_id=created.json()["id"]))
    assert saved.status_code == 201
    assert saved.json()["protocol_version"] == "upper-body-side-v2"


def test_old_setup_without_reference_mode_can_still_link(client):
    video = seed_video(client)
    analysis = client.post("/analyses", json={"request_id": "old-setup", "video_id": video,
        "setup": {"side": "right", "facing_direction": "left"}}).json()
    saved = client.post("/sessions", json=session_payload(video_id=video, analysis_id=analysis["id"],
        setup={"side": "right", "facing_direction": "left", "reference_mode": "none"}))
    assert saved.status_code == 201


def test_failed_analysis_does_not_prevent_symptom_save_or_reanalysis_history(client):
    video = seed_video(client)
    setup = {"side": "right", "facing_direction": "left"}
    first = client.post("/analyses", json={"request_id": "a1", "video_id": video, "setup": setup}).json()
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET status='failed',error='귀 검출 실패' WHERE id=?", (first["id"],))
    saved = client.post("/sessions", json=session_payload(video_id=video, analysis_id=first["id"])).json()
    second = client.post("/analyses", json={"request_id": "a2", "video_id": video, "setup": setup}).json()
    updated = client.patch(f"/sessions/{saved['id']}", json={"analysis_id": second["id"]})
    assert updated.status_code == 200
    assert len(updated.json()["analysis_history"]) == 2
    assert updated.json()["symptoms"]["notes"] == "분석 없이도 보존"


def test_worker_claim_and_recovery(client):
    video = seed_video(client)
    client.post("/analyses", json={"request_id": "a1", "video_id": video,
                                  "setup": {"side": "right", "facing_direction": "left"}})
    directory = client.app.state.data_dir
    first = claim(directory)
    assert first is not None
    assert claim(directory) is None
    recover_interrupted(directory)
    assert claim(directory)["id"] == first["id"]


def test_filters_use_korean_capture_date(client):
    client.post("/sessions", json=session_payload(captured_at="2026-10-30T16:00:00+00:00"))
    assert client.get("/sessions?date_from=2026-10-31&date_to=2026-10-31").json()["total"] == 1
    assert client.get("/sessions?date_from=2026-11-01&date_to=2026-10-01").status_code == 422


def test_upload_native_filename_and_idempotent_retry(client, monkeypatch):
    import backend.main as api

    def prepare(source, target, name):
        target.mkdir()
        source.rename(target / "original.mp4")
        return {"original_filename": name, "original_file": "original.mp4", "duration_seconds": 1,
                "width": 100, "height": 100, "rotation": 0, "size_bytes": 3}

    monkeypatch.setattr(api, "validate_and_prepare", prepare)
    fields = {"request_id": "upload-1", "original_filename": "팔 들기.mp4"}
    first = client.post("/videos", data=fields, files={"file": ("cache-uuid.mp4", b"abc", "video/mp4")})
    second = client.post("/videos", data=fields, files={"file": ("cache-uuid.mp4", b"abc", "video/mp4")})
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    assert first.json()["original_filename"] == "팔 들기.mp4"
    assert "original_file" not in first.json()
    assert client.post("/videos", data=fields, files={"file": ("cache.mp4", b"different", "video/mp4")}).status_code == 409


def test_empty_legacy_database_is_archived_without_dropping_tables(tmp_path):
    with sqlite3.connect(tmp_path / "app.sqlite3") as connection:
        connection.execute("CREATE TABLE participants(id TEXT PRIMARY KEY)")
    db.initialize(tmp_path)
    with db.reader(tmp_path) as connection:
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "participants" in tables
        assert any(name.startswith("legacy_") and name.endswith("_participants") for name in tables)
        assert "created_at" in {row[1] for row in connection.execute("PRAGMA table_info(participants)")}


def test_populated_legacy_database_is_not_changed(tmp_path):
    with sqlite3.connect(tmp_path / "app.sqlite3") as connection:
        connection.execute("CREATE TABLE participants(id TEXT PRIMARY KEY)")
        connection.execute("INSERT INTO participants VALUES ('P1')")
    with pytest.raises(RuntimeError, match="자동 변경하지"):
        db.initialize(tmp_path)
    with db.reader(tmp_path) as connection:
        assert connection.execute("SELECT id FROM participants").fetchone()[0] == "P1"
        assert {row[1] for row in connection.execute("PRAGMA table_info(participants)")} == {"id"}
