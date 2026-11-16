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


def test_raised_protocol_roundtrip_retry_and_patch_comparison(client):
    payload = session_payload(captured_at="2026-11-07")
    payload["setup"]["capture_protocol"] = "upper-body-side-raised-v1"
    created = client.post("/sessions", json=payload)
    assert created.status_code == 201
    raised = created.json()
    assert raised["captured_at"] == "2026-11-07"
    assert raised["protocol_version"] == "upper-body-side-raised-v1"
    assert client.post("/sessions", json=payload).json()["id"] == raised["id"]
    # Unanalysed setup corrections must update the grouping protocol too.
    legacy = client.patch(f"/sessions/{raised['id']}", json={"setup": {"side": "right", "facing_direction": "left"}})
    assert legacy.status_code == 200
    assert legacy.json()["protocol_version"] == "upper-body-side-v2"
    assert legacy.json()["comparison_key"] != raised["comparison_key"]


def test_pre_and_post_symptoms_roundtrip_and_keep_zero_separate_from_missing(client):
    symptoms = {
        "pain_before": 0, "pain_during": 5, "pain_after": 2,
        "pain_before_recorded_at": "2026-10-31T00:00:00Z", "pain_before_source": "before_recording",
        "pain_after_recorded_at": "2026-10-31T00:01:00Z", "pain_after_source": "after_recording",
        "pain_phases": ["raising", "after_movement"], "pain_after_duration": "ongoing",
        "completion_status": "stopped", "stop_reason": "pain",
    }
    payload = session_payload(symptoms=symptoms)
    saved = client.post("/sessions", json=payload)
    assert saved.status_code == 201
    record_id = saved.json()["id"]
    assert client.post("/sessions", json=payload).json()["id"] == record_id
    restored = client.get(f"/sessions/{record_id}").json()["symptoms"]
    assert restored["pain_before"] == 0
    assert restored["pain_after"] == 2
    assert restored["pain_before_source"] == "before_recording"
    assert restored["pain_after_source"] == "after_recording"
    assert restored["pain_before_recorded_at"] == "2026-10-31T09:00:00+09:00"
    assert restored["pain_after_recorded_at"] == "2026-10-31T09:01:00+09:00"
    assert restored["pain_phases"] == ["raising", "after_movement"]
    assert restored["pain_after_duration"] == "ongoing"
    assert restored["completion_status"] == "stopped"
    assert restored["stop_reason"] == "pain"
    assert client.get("/sessions").json()["items"][0]["symptoms"] == restored


def test_legacy_symptoms_keep_original_response_loss_retry_hash(client):
    from backend.main import fingerprint

    # This is the canonical body stored before timing fields were introduced.
    # Simulate an already committed old request whose response the client lost.
    old_body = {
        "captured_at": "2026-10-31T09:00:00+09:00", "movement_id": "shoulder_flexion",
        "setup": {"side": "right", "facing_direction": "left", "lens_height_cm": None,
                  "distance_cm": None, "tripod_used": False, "side_view_confirmed": False,
                  "level_confirmed": False, "lighting": "", "clothing": "", "notes": ""},
        "video_id": None, "analysis_id": None,
        "symptoms": {"pain_before": 0, "pain_during": None, "pain_regions": [], "group_pain": {},
                     "neck_pain": None, "arm_tingling": None, "situations": [], "treatments": [],
                     "exercise": "", "notes": "분석 없이도 보존"},
    }
    first = client.post("/sessions", json=session_payload())
    assert first.status_code == 201
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("UPDATE sessions SET request_hash=?,symptoms=? WHERE id=?",
                           (fingerprint(old_body), db.encode(old_body["symptoms"]), first.json()["id"]))
    retried = client.post("/sessions", json=session_payload())
    assert retried.status_code == 201
    assert retried.json()["id"] == first.json()["id"]
    symptoms = retried.json()["symptoms"]
    assert "pain_after" not in symptoms
    assert "pain_before_source" not in symptoms
    assert "other_pain_location" not in symptoms
    assert "other_pain_score" not in symptoms
    assert "shoulder_pain" not in symptoms
    assert "shoulder_pain_before" not in symptoms
    assert "arm_tingling_score" not in symptoms
    assert symptoms["pain_before"] == 0


@pytest.mark.parametrize("presence,score", [(True, 0), (True, 10), (True, None), (False, None), (None, 5)])
def test_arm_tingling_score_roundtrip_retry_and_patch(client, presence, score):
    payload = session_payload(symptoms={"arm_tingling": presence, "arm_tingling_score": score})
    created = client.post("/sessions", json=payload)
    assert created.status_code == 201, created.text
    record_id = created.json()["id"]
    assert client.post("/sessions", json=payload).json()["id"] == record_id
    restored = client.get(f"/sessions/{record_id}").json()["symptoms"]
    assert restored["arm_tingling"] is presence
    assert restored["arm_tingling_score"] == score
    assert client.get("/sessions").json()["items"][0]["symptoms"] == restored
    changed_payload = {**payload, "symptoms": {"arm_tingling": presence, "arm_tingling_score": 4}}
    assert client.post("/sessions", json=changed_payload).status_code == 409
    for changed_score in (0, None):
        changed = client.patch(f"/sessions/{record_id}", json={
            "symptoms": {**restored, "arm_tingling_score": changed_score},
        })
        assert changed.status_code == 200
        assert changed.json()["symptoms"]["arm_tingling_score"] == changed_score
        assert client.get(f"/sessions/{record_id}").json()["symptoms"]["arm_tingling_score"] == changed_score


@pytest.mark.parametrize("presence", [True, False, None])
def test_legacy_arm_tingling_presence_never_invents_a_score(client, presence):
    payload = session_payload(symptoms={"arm_tingling": presence})
    created = client.post("/sessions", json=payload)
    assert created.status_code == 201
    record_id = created.json()["id"]
    assert client.post("/sessions", json=payload).json()["id"] == record_id
    symptoms = client.get(f"/sessions/{record_id}").json()["symptoms"]
    assert symptoms["arm_tingling"] is presence
    assert "arm_tingling_score" not in symptoms


@pytest.mark.parametrize("score", [-1, 11, 2.5, True, "3", []])
def test_arm_tingling_score_requires_a_strict_integer_in_range(client, score):
    response = client.post("/sessions", json=session_payload(symptoms={"arm_tingling": True, "arm_tingling_score": score}))
    assert response.status_code == 422
    assert client.get("/sessions").json()["total"] == 0


def test_other_pain_location_roundtrip_retry_and_patch(client):
    text = "오른쪽 팔꿈치 바깥쪽과 손목\n컴퓨터 작업 후 더 아파요."
    payload = session_payload(symptoms={"pain_before": 0, "pain_after": 4, "neck_pain": True,
                                       "group_pain": {"neck": 3}, "other_pain_location": text, "other_pain_score": 2})
    created = client.post("/sessions", json=payload)
    assert created.status_code == 201, created.text
    saved = created.json()
    assert saved["symptoms"]["other_pain_location"] == text
    assert saved["symptoms"]["other_pain_score"] == 2
    assert saved["symptoms"]["pain_after"] == 4
    assert saved["symptoms"]["group_pain"]["neck"] == 3
    assert saved["symptoms"]["pain_regions"] == []
    assert client.post("/sessions", json=payload).json()["id"] == saved["id"]
    assert client.get(f"/sessions/{saved['id']}").json()["symptoms"]["other_pain_location"] == text
    changed = client.patch(f"/sessions/{saved['id']}", json={"symptoms": {**saved["symptoms"], "other_pain_location": "", "other_pain_score": None}})
    assert changed.status_code == 200
    assert changed.json()["symptoms"]["other_pain_location"] == ""
    assert changed.json()["symptoms"]["other_pain_score"] is None


@pytest.mark.parametrize("value", ["가" * 1001, None, ["팔꿈치"]])
def test_other_pain_location_rejects_overlong_or_nontext(client, value):
    response = client.post("/sessions", json=session_payload(symptoms={"other_pain_location": value}))
    assert response.status_code == 422
    assert client.get("/sessions").json()["total"] == 0


@pytest.mark.parametrize("score", [0, 10, None])
def test_other_pain_score_keeps_zero_and_unknown_distinct(client, score):
    response = client.post("/sessions", json=session_payload(symptoms={"other_pain_location": "오른쪽 팔꿈치", "other_pain_score": score}))
    assert response.status_code == 201
    assert response.json()["symptoms"]["other_pain_score"] == score


@pytest.mark.parametrize("symptoms", [
    {"other_pain_location": "팔꿈치", "other_pain_score": -1},
    {"other_pain_location": "팔꿈치", "other_pain_score": 11},
    {"other_pain_location": "팔꿈치", "other_pain_score": 1.5},
    {"other_pain_location": "팔꿈치", "other_pain_score": True},
    {"other_pain_location": "팔꿈치", "other_pain_score": "3"},
    {"other_pain_score": 3}, {"other_pain_location": "  ", "other_pain_score": 0},
])
def test_other_pain_score_requires_integer_range_and_location(client, symptoms):
    response = client.post("/sessions", json=session_payload(symptoms=symptoms))
    assert response.status_code == 422
    assert client.get("/sessions").json()["total"] == 0


@pytest.mark.parametrize("presence,score", [(True, None), (True, 4), (False, 0), (None, None)])
def test_shoulder_pain_presence_is_separate_from_unselected_intensity(client, presence, score):
    payload = session_payload(symptoms={"shoulder_pain": presence, "pain_after": score})
    first = client.post("/sessions", json=payload)
    assert first.status_code == 201, first.text
    saved = first.json()
    assert saved["symptoms"]["shoulder_pain"] is presence
    assert saved["symptoms"]["pain_after"] == score
    assert client.post("/sessions", json=payload).json()["id"] == saved["id"]
    restored = client.get(f"/sessions/{saved['id']}").json()["symptoms"]
    assert restored["shoulder_pain"] is presence and restored["pain_after"] == score
    patched = client.patch(f"/sessions/{saved['id']}", json={"symptoms": {**restored, "shoulder_pain": None, "pain_after": None}})
    assert patched.status_code == 200
    assert patched.json()["symptoms"]["shoulder_pain"] is None


@pytest.mark.parametrize("value", [0, 1, "yes", "false"])
def test_shoulder_pain_presence_requires_boolean_or_null(client, value):
    assert client.post("/sessions", json=session_payload(symptoms={"shoulder_pain": value})).status_code == 422


@pytest.mark.parametrize("presence,score", [(True, None), (True, 4), (False, 0), (None, None)])
def test_pre_shoulder_presence_roundtrip_preserves_unselected_score_and_post_state(client, presence, score):
    payload = session_payload(symptoms={"shoulder_pain_before": presence, "pain_before": score,
                                       "shoulder_pain": True, "pain_after": 6})
    created = client.post("/sessions", json=payload)
    assert created.status_code == 201, created.text
    saved = created.json()
    assert client.post("/sessions", json=payload).json()["id"] == saved["id"]
    symptoms = client.get(f"/sessions/{saved['id']}").json()["symptoms"]
    assert symptoms["shoulder_pain_before"] is presence and symptoms["pain_before"] == score
    assert symptoms["shoulder_pain"] is True and symptoms["pain_after"] == 6


@pytest.mark.parametrize("value", [0, 1, "yes", "false"])
def test_pre_shoulder_presence_requires_boolean_or_null(client, value):
    assert client.post("/sessions", json=session_payload(symptoms={"shoulder_pain_before": value})).status_code == 422


@pytest.mark.parametrize("symptoms", [
    {"pain_after": 11}, {"pain_after": -1}, {"pain_after": True}, {"pain_after": 1.5},
    {"pain_before_recorded_at": "2026-10-31T09:00:00"},
    {"pain_after_recorded_at": "2026-10-31T09:00:00"},
    {"pain_before_source": "after_recording"}, {"pain_after_source": "before_recording"},
    {"pain_phases": ["none", "raising"]}, {"pain_phases": ["raising", "raising"]},
    {"pain_phases": ["unknown_phase"]}, {"pain_after_duration": "forever"},
    {"completion_status": "completed", "stop_reason": "pain"}, {"stop_reason": "pain"},
    {"completion_status": "stopped", "stop_reason": "unknown_reason"},
])
def test_invalid_post_recording_answers_are_rejected(client, symptoms):
    response = client.post("/sessions", json=session_payload(symptoms=symptoms))
    assert response.status_code == 422
    assert client.get("/sessions").json()["total"] == 0


def test_recalled_and_unknown_post_recording_answers_are_preserved(client):
    symptoms = {"pain_before": None, "pain_after": 0, "pain_after_source": "recalled",
                "pain_after_recorded_at": "2026-11-02T12:00:00+09:00", "pain_phases": ["none"],
                "pain_after_duration": "none", "completion_status": "completed", "stop_reason": None}
    saved = client.post("/sessions", json=session_payload(symptoms=symptoms))
    assert saved.status_code == 201
    actual = saved.json()["symptoms"]
    assert actual["pain_before"] is None
    assert actual["pain_after"] == 0
    assert actual["pain_after_source"] == "recalled"
    assert actual["pain_phases"] == ["none"]
    patched = client.patch(f"/sessions/{saved.json()['id']}", json={"symptoms": {
        **symptoms, "pain_phases": [], "pain_after_duration": "unknown", "completion_status": None,
    }})
    assert patched.status_code == 200
    assert patched.json()["symptoms"]["pain_after_duration"] == "unknown"
    assert patched.json()["symptoms"]["completion_status"] is None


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


@pytest.mark.parametrize("movement", ["shoulder_flexion", "shoulder_abduction", "shoulder_external_rotation"])
def test_new_analyses_reject_retired_capture_mode(client, movement):
    video = seed_video(client)
    setup = {"movement_id": movement, "side": "right", "facing_direction": "left", "reference_mode": "aruco_pair"}
    payload = {"request_id": "upper-body", "video_id": video, "setup": setup}
    assert client.post("/analyses", json=payload).status_code == 422
    with db.reader(client.app.state.data_dir) as connection:
        assert connection.execute("SELECT count(*) FROM analyses").fetchone()[0] == 0


def test_frozen_legacy_symptom_only_submission_can_finish_and_retry(client):
    from backend.main import fingerprint, request_value
    from backend.schemas import SessionCreate

    payload = session_payload(setup={"side": "right", "facing_direction": "left", "reference_mode": "aruco_pair"})
    first = client.post("/sessions", json=payload)
    assert first.status_code == 201
    assert first.json()["setup"]["reference_mode"] == "none"
    assert first.json()["symptoms"]["notes"] == payload["symptoms"]["notes"]
    assert client.post("/sessions", json=payload).json()["id"] == first.json()["id"]
    with db.transaction(client.app.state.data_dir) as connection:
        # A response lost before the upgrade returns its stored setup verbatim, too.
        connection.execute("UPDATE sessions SET setup=?,request_hash=? WHERE id=?",
                           (db.encode(payload["setup"]), fingerprint(request_value(SessionCreate.model_validate(payload))), first.json()["id"]))
    retried = client.post("/sessions", json=payload)
    assert retried.status_code == 201
    assert retried.json()["setup"]["reference_mode"] == "aruco_pair"
    assert client.get("/sessions").json()["total"] == 1


def test_archived_analysis_remains_readable_and_reanalysis_preserves_history(client):
    import csv
    import io

    video = seed_video(client)
    current_setup = {"side": "right", "facing_direction": "left", "reference_mode": "none"}
    old_setup = {**current_setup, "reference_mode": "aruco_pair"}
    old = client.post("/analyses", json={"request_id": "archived-analysis", "video_id": video, "setup": current_setup}).json()
    quality = {"status": "available", "valid_duration_ratio": 1, "valid_rep_count": 3,
               "longest_missing_seconds": 0, "reasons": [], "baseline_valid": True}
    result = {"reference_mode": "aruco_pair", "versions": {"metric": "upper-body-2d-v2", "protocol": "upper-body-side-v2"},
              "repetitions": [], "metrics": {
                  "arm_trunk_angle_deg": {"value": 121.5, "baseline": 0, "change": 121.5,
                                          "reference": "thorax_surface_marker_axis", "quality": quality},
                  "arm_elevation_deg": {"value": 135, "baseline": 0, "change": 135,
                                        "reference": "camera_vertical", "quality": quality}}}
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET setup=?,result=?,status='completed',progress=1 WHERE id=?",
                           (db.encode(old_setup), db.encode(result), old["id"]))
    # A completed pre-upgrade draft may still be saved with its original result.
    saved = client.post("/sessions", json=session_payload(
        setup=old_setup, video_id=video, analysis_id=old["id"]))
    assert saved.status_code == 201
    record = saved.json()
    for response in (client.get(f"/analyses/{old['id']}"),
                     client.get(f"/sessions/{record['id']}"), client.get("/sessions")):
        assert response.status_code == 200
    restored = client.get(f"/sessions/{record['id']}").json()
    assert restored["setup"]["reference_mode"] == "aruco_pair"
    assert restored["analysis"]["result"] == result
    assert client.get("/sessions").json()["items"][0]["analysis_history"][0]["result"] == result
    edited = client.patch(f"/sessions/{record['id']}", json={"symptoms": {"notes": "옛 기록 메모 수정"}})
    assert edited.status_code == 200
    assert edited.json()["analysis"]["result"] == result
    rows = list(csv.DictReader(io.StringIO(client.get("/reports?format=csv").content.decode("utf-8-sig"))))
    assert rows[0]["arm_trunk_angle_deg_value"] == "121.5"
    assert rows[0]["arm_elevation_deg_value"] == "135.0"
    assert client.get("/reports?format=pdf").content.startswith(b"%PDF-")
    new = client.post("/analyses", json={"request_id": "current-analysis", "video_id": video, "setup": current_setup}).json()
    # Do not silently relabel an old result by only changing its setup.
    assert client.patch(f"/sessions/{record['id']}", json={"setup": current_setup}).status_code == 409
    updated = client.patch(f"/sessions/{record['id']}", json={"setup": current_setup, "analysis_id": new["id"]})
    assert updated.status_code == 200
    assert updated.json()["setup"]["reference_mode"] == "none"
    history = {item["id"]: item for item in updated.json()["analysis_history"]}
    assert len(history) == 2
    assert history[old["id"]]["result"] == result
    assert history[old["id"]]["setup"]["reference_mode"] == "aruco_pair"
    assert updated.json()["comparison_key"] != record["comparison_key"]


def test_archived_symptom_only_record_can_be_read_and_edited(client):
    saved = client.post("/sessions", json=session_payload()).json()
    setup = {"side": "right", "facing_direction": "left", "reference_mode": "aruco_pair"}
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("UPDATE sessions SET setup=? WHERE id=?", (db.encode(setup), saved["id"]))
    assert client.get(f"/sessions/{saved['id']}").status_code == 200
    assert client.patch(f"/sessions/{saved['id']}", json={"symptoms": {"notes": "보존"}}).status_code == 200
    assert client.patch(f"/sessions/{saved['id']}", json={"setup": setup}).status_code == 200
    new = client.post("/sessions", json=session_payload(request_id="new")).json()
    assert client.patch(f"/sessions/{new['id']}", json={"setup": setup}).status_code == 422


def test_worker_does_not_reinterpret_pre_upgrade_queued_analysis(client, monkeypatch):
    import analysis.pipeline
    from backend.worker import process_job

    video = seed_video(client)
    pending = client.post("/analyses", json={"request_id": "old-queued", "video_id": video,
        "setup": {"side": "right", "facing_direction": "left"}}).json()
    old_setup = {"side": "right", "facing_direction": "left", "reference_mode": "aruco_pair"}
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET setup=? WHERE id=?", (db.encode(old_setup), pending["id"]))
    def unexpected(*args, **kwargs):
        pytest.fail("Retired queued analyses must not change measurement semantics")
    monkeypatch.setattr(analysis.pipeline, "analyze_video", unexpected)
    process_job(client.app.state.data_dir, claim(client.app.state.data_dir), estimator=None)
    response = client.get(f"/analyses/{pending['id']}").json()
    assert response["status"] == "failed"
    assert "다시 분석" in response["error"]
    assert response["setup"] == old_setup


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


def test_date_only_record_roundtrip_filters_and_retry(client):
    payload = session_payload(captured_at="2024-02-29")
    saved = client.post("/sessions", json=payload)
    assert saved.status_code == 201
    assert saved.json()["captured_at"] == "2024-02-29"
    assert client.post("/sessions", json=payload).json()["id"] == saved.json()["id"]
    assert client.get(f"/sessions/{saved.json()['id']}").json()["captured_at"] == "2024-02-29"
    assert client.get("/sessions?date_from=2024-02-29&date_to=2024-02-29").json()["total"] == 1
    assert client.get("/sessions?date_from=2024-03-01").json()["total"] == 0


@pytest.mark.parametrize("value", ["2026-02-29", "1900-02-29", "2026-04-31", "2026-13-01", "2026-1-7", "2026-11-07T00:00:00"])
def test_invalid_record_dates_are_rejected(client, value):
    assert client.post("/sessions", json=session_payload(captured_at=value)).status_code == 422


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
