"""User-run authentication and member-ownership regressions; never auto-executed."""
from __future__ import annotations

import hashlib
import json
import time

import pytest
from fastapi.testclient import TestClient

from backend import db
from backend.main import create_app

PASSWORD = "correct horse battery staple"
SETUP = {"side": "right", "facing_direction": "left"}


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        yield client


def register(api, email="member-a@example.com", nickname="회원", password=PASSWORD):
    response = api.post("/auth/register", json={"email": email, "nickname": nickname, "password": password})
    assert response.status_code == 201, response.text
    return response.json()


def headers(account):
    return {"Authorization": f"Bearer {account['token']}"}


@pytest.fixture
def members(api):
    return register(api), register(api, "member-b@example.com")


def record_payload(request_id="record-a", **changes):
    return {"request_id": request_id, "captured_at": "2026-11-02T10:00:00+09:00",
            "setup": dict(SETUP), "symptoms": {"pain_before": 0, "notes": "회원 기록"}, **changes}


def seed_video(api, owner_id, name="video-a"):
    root = api.app.state.data_dir
    metadata = {"original_filename": "팔 들기.mp4", "original_file": "original.mp4",
                "duration_seconds": 10, "width": 1080, "height": 1920, "rotation": 0, "size_bytes": 5}
    with db.transaction(root) as connection:
        connection.execute(
            "INSERT INTO videos (id,request_id,request_hash,metadata,created_at,owner_user_id) VALUES (?,?,?,?,?,?)",
            (name, name, "seed-hash", db.encode(metadata), db.now(), owner_id))
    folder = root / "videos" / name
    folder.mkdir()
    (folder / "original.mp4").write_bytes(b"video")
    (folder / "playback.mp4").write_bytes(b"video")
    (folder / "thumbnail.jpg").write_bytes(b"image")
    return name


def complete_analysis(api, analysis_id):
    metric = {"value": None, "baseline": None, "change": None, "unit": "deg", "quality": {
        "status": "unavailable", "valid_duration_ratio": 0, "valid_rep_count": 0,
        "longest_missing_seconds": 10, "reasons": ["person_missing"], "baseline_valid": False,
        "validation_status": "unvalidated",
    }}
    result = {"metrics": {name: metric for name in ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg")},
              "versions": {"metric": "2d-angles-v1"}, "repetitions": []}
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET status='completed',result=?,progress=1 WHERE id=?",
                           (db.encode(result), analysis_id))
    folder = api.app.state.data_dir / "analyses" / analysis_id
    folder.mkdir()
    (folder / "frames.csv").write_text("frame,time_s\n0,0\n", encoding="utf-8")


def test_registration_normalizes_email_keeps_nickname_nonunique_and_hashes_secrets(api):
    first = register(api, "  MEMBER@example.com  ", " 같은 이름 ")
    assert first["user"]["email"] == "member@example.com"
    assert first["user"]["nickname"] == "같은 이름"
    assert set(first["user"]) == {"id", "email", "nickname"}
    second = register(api, "other@example.com", "같은 이름")
    assert second["user"]["id"] != first["user"]["id"]
    assert first["token"] != second["token"]
    assert api.get("/auth/me", headers=headers(first)).json() == first["user"]
    duplicate = api.post("/auth/register", json={"email": "MEMBER@example.com", "nickname": "다른 닉네임", "password": PASSWORD})
    assert duplicate.status_code == 409
    with db.reader(api.app.state.data_dir) as connection:
        user = connection.execute("SELECT * FROM users WHERE id=?", (first["user"]["id"],)).fetchone()
        session = connection.execute("SELECT * FROM auth_sessions WHERE user_id=?", (first["user"]["id"],)).fetchone()
    assert user["password_hash"].startswith("$argon2")
    assert user["password_hash"] != PASSWORD
    assert first["token"] not in json.dumps(dict(session))
    assert session["token_hash"] == hashlib.sha256(first["token"].encode()).hexdigest()
    assert 29 * 86400 < session["expires_at"] - time.time() <= 30 * 86400


@pytest.mark.parametrize("field,value", [
    ("password", "abc"), ("password", "x" * 129), ("nickname", " "),
    ("nickname", "가" * 31), ("email", "not-an-email"),
])
def test_registration_rejects_invalid_inputs_without_creating_member(api, field, value):
    body = {"email": "new@example.com", "nickname": "회원", "password": PASSWORD, field: value}
    assert api.post("/auth/register", json=body).status_code == 422
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def test_validation_errors_do_not_echo_password_or_request_input(api):
    secret = "secret-leak"
    response = api.post("/auth/register", json={
        "email": "private-invalid-email", "nickname": "회원", "password": secret,
    })
    assert response.status_code == 422
    assert secret not in response.text
    assert "private-invalid-email" not in response.text
    assert all(set(error) == {"loc", "msg", "type"} for error in response.json()["detail"])

    account = register(api)
    invalid_new_password = "private-new-password-" * 10
    changed = api.post("/auth/change-password", headers=headers(account), json={
        "current_password": PASSWORD, "new_password": invalid_new_password,
    })
    assert changed.status_code == 422
    assert PASSWORD not in changed.text
    assert invalid_new_password not in changed.text
    assert all("input" not in error and "ctx" not in error for error in changed.json()["detail"])
    assert api.get("/auth/me", headers=headers(account)).status_code == 200


def test_password_spaces_are_not_silently_removed(api):
    password = "  spaces are part of this password  "
    register(api, password=password)
    assert api.post("/auth/login", json={"email": "member-a@example.com", "password": password}).status_code == 200
    assert api.post("/auth/login", json={"email": "member-a@example.com", "password": password.strip()}).status_code == 401


def test_bad_login_does_not_distinguish_unknown_email(api):
    register(api)
    known = api.post("/auth/login", json={"email": "member-a@example.com", "password": "incorrect password here"})
    unknown = api.post("/auth/login", json={"email": "unknown@example.com", "password": "incorrect password here"})
    assert known.status_code == unknown.status_code == 401
    assert known.json() == unknown.json()


def test_repeated_login_failures_are_limited_and_survive_app_restart(api):
    register(api)
    body = {"email": "member-a@example.com", "password": "incorrect password here"}
    responses = [api.post("/auth/login", json=body) for _ in range(7)]
    assert responses[0].status_code == 401
    assert responses[-1].status_code == 429
    with TestClient(create_app(api.app.state.data_dir)) as restarted:
        assert restarted.post("/auth/login", json=body).status_code == 429


def test_repeated_registration_requests_are_limited(api):
    body = {"email": "same@example.com", "nickname": "회원", "password": PASSWORD}
    responses = [api.post("/auth/register", json=body) for _ in range(11)]
    assert responses[0].status_code == 201
    assert responses[-1].status_code == 429


def test_logout_revokes_only_current_device(api):
    account = register(api)
    second = api.post("/auth/login", json={"email": "member-a@example.com", "password": PASSWORD}).json()
    assert api.post("/auth/logout", headers=headers(account)).status_code == 204
    assert api.get("/auth/me", headers=headers(account)).status_code == 401
    assert api.get("/auth/me", headers=headers(second)).status_code == 200


def test_expired_session_cannot_access_records(api):
    account = register(api)
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("UPDATE auth_sessions SET expires_at=? WHERE user_id=?", (time.time() - 1, account["user"]["id"]))
    assert api.get("/auth/me", headers=headers(account)).status_code == 401
    assert api.get("/sessions", headers=headers(account)).status_code == 401


def test_profile_and_password_changes_require_current_member_and_revoke_all_sessions(api):
    account = register(api)
    second = api.post("/auth/login", json={"email": "member-a@example.com", "password": PASSWORD}).json()
    assert api.patch("/auth/me", json={"nickname": " 새 닉네임 "}, headers=headers(account)).json()["nickname"] == "새 닉네임"
    assert api.patch("/auth/me", json={"email": "change@example.com"}, headers=headers(account)).status_code == 422
    failed = api.post("/auth/change-password", json={"current_password": "incorrect password here", "new_password": "new correct password here"}, headers=headers(account))
    assert failed.status_code == 400
    assert api.get("/auth/me", headers=headers(account)).status_code == 200
    changed = api.post("/auth/change-password", json={"current_password": PASSWORD, "new_password": "new correct password here"}, headers=headers(account))
    assert changed.status_code == 204
    assert api.get("/auth/me", headers=headers(account)).status_code == 401
    assert api.get("/auth/me", headers=headers(second)).status_code == 401
    assert api.post("/auth/login", json={"email": "member-a@example.com", "password": PASSWORD}).status_code == 401
    assert api.post("/auth/login", json={"email": "member-a@example.com", "password": "new correct password here"}).status_code == 200


def test_local_password_recovery_preserves_records_and_revokes_tokens(api):
    from backend.reset_password import reset_password

    account = register(api)
    saved = api.post("/sessions", json=record_payload(), headers=headers(account)).json()
    reset_password(api.app.state.data_dir, " MEMBER-A@example.com ", "operator recovery password")
    assert api.get("/auth/me", headers=headers(account)).status_code == 401
    restored = api.post("/auth/login", json={"email": "member-a@example.com", "password": "operator recovery password"}).json()
    assert api.get(f"/sessions/{saved['id']}", headers=headers(restored)).status_code == 200


def test_withdrawal_removes_account_but_preserves_unowned_research_materials(api, members):
    a, b = members
    root = api.app.state.data_dir
    second_login = api.post("/auth/login", json={"email": a["user"]["email"], "password": PASSWORD}).json()
    video = seed_video(api, a["user"]["id"])
    analysis = api.post("/analyses", json={"request_id": "withdraw-analysis", "video_id": video, "setup": SETUP}, headers=headers(a)).json()
    complete_analysis(api, analysis["id"])
    queued = api.post("/analyses", json={"request_id": "withdraw-queued", "video_id": video, "setup": SETUP}, headers=headers(a)).json()
    saved = api.post("/sessions", json=record_payload(video_id=video, analysis_id=analysis["id"]), headers=headers(a)).json()
    b_record = api.post("/sessions", json=record_payload("b-keep"), headers=headers(b)).json()
    assert api.request("DELETE", "/auth/me", headers=headers(a), json={"current_password": "wrong"}).status_code == 400
    assert api.get("/auth/me", headers=headers(a)).status_code == 200
    assert api.request("DELETE", "/auth/me", headers=headers(a), json={"current_password": PASSWORD}).status_code == 204
    for login in (a, second_login):
        assert api.get("/auth/me", headers=headers(login)).status_code == 401
    assert api.post("/auth/login", json={"email": a["user"]["email"], "password": PASSWORD}).status_code == 401
    with db.reader(root) as connection:
        assert connection.execute("SELECT * FROM users WHERE id=?", (a["user"]["id"],)).fetchone() is None
        assert connection.execute("SELECT count(*) FROM auth_sessions WHERE user_id=?", (a["user"]["id"],)).fetchone()[0] == 0
        row = connection.execute("SELECT * FROM sessions WHERE id=?", (saved["id"],)).fetchone()
        assert row["owner_user_id"] is None
        assert row["participant_id"] == saved["participant_id"]
        assert json.loads(row["symptoms"])["notes"] == "회원 기록"
        assert connection.execute("SELECT owner_user_id FROM videos WHERE id=?", (video,)).fetchone()[0] is None
        assert connection.execute("SELECT status FROM analyses WHERE id=?", (queued["id"],)).fetchone()[0] == "queued"
        assert connection.execute("SELECT count(*) FROM session_analyses WHERE session_id=?", (saved["id"],)).fetchone()[0] == 1
    assert (root / "videos" / video / "original.mp4").read_bytes() == b"video"
    assert (root / "analyses" / analysis["id"] / "frames.csv").is_file()
    assert api.get(f"/sessions/{b_record['id']}", headers=headers(b)).status_code == 200
    rejoined = register(api, email=a["user"]["email"])
    assert rejoined["user"]["id"] != a["user"]["id"]
    assert api.get("/sessions", headers=headers(rejoined)).json()["total"] == 0
    for account in (b, rejoined):
        for path in (f"/sessions/{saved['id']}", f"/videos/{video}/playback",
                     f"/videos/{video}/thumbnail", f"/analyses/{analysis['id']}",
                     f"/analyses/{analysis['id']}/frames.csv"):
            assert api.get(path, headers=headers(account)).status_code == 404


def test_requests_authorized_before_withdrawal_cannot_commit_new_records(api, monkeypatch):
    from backend.auth import CurrentMember, current_member, token_hash

    account = register(api)
    root = api.app.state.data_dir
    with db.reader(root) as connection:
        participant_id = connection.execute("SELECT participant_id FROM users WHERE id=?", (account["user"]["id"],)).fetchone()[0]
    stale = CurrentMember(account["user"]["id"], participant_id, token_hash(account["token"]))
    assert api.request("DELETE", "/auth/me", json={"current_password": PASSWORD}, headers=headers(account)).status_code == 204
    # Emulate the dependency having already accepted this token before withdrawal.
    api.app.dependency_overrides[current_member] = lambda: stale
    outputs = []
    def prepare(_incoming, output, filename):
        output.mkdir()
        (output / "original.mp4").write_bytes(b"temporary output")
        outputs.append(output)
        return {"original_filename": filename, "original_file": "original.mp4", "duration_seconds": 1,
                "width": 10, "height": 10, "rotation": 0, "size_bytes": 1}
    monkeypatch.setattr("backend.main.validate_and_prepare", prepare)
    try:
        assert api.post("/sessions", json=record_payload()).status_code == 401
        assert api.post("/analyses", json={"request_id": "late-analysis", "video_id": "missing", "setup": SETUP}).status_code == 401
        upload = api.post("/videos", data={"request_id": "late-upload"}, files={"file": ("late.mp4", b"x", "video/mp4")})
        assert upload.status_code == 401
        assert outputs and all(not output.exists() for output in outputs)
        assert not list((root / "incoming").iterdir())
        assert api.patch("/auth/me", json={"nickname": "late"}).status_code == 401
        assert api.get("/auth/me").status_code == 401
    finally:
        api.app.dependency_overrides.clear()
    with db.reader(root) as connection:
        assert connection.execute("SELECT count(*) FROM sessions").fetchone()[0] == 0
        assert connection.execute("SELECT count(*) FROM videos").fetchone()[0] == 0


def test_anonymous_access_is_blocked_but_health_and_catalog_remain_public(api):
    assert api.get("/health").status_code == 200
    assert api.get("/movements").status_code == 200
    for path in ("/sessions", "/sessions/missing", "/analyses/missing", "/analyses/missing/frames.csv",
                 "/videos/missing/playback", "/videos/missing/thumbnail", "/reports?format=csv", "/auth/me"):
        assert api.get(path).status_code == 401, path
    assert api.post("/sessions", json=record_payload()).status_code == 401
    assert api.post("/analyses", json={"request_id": "a", "video_id": "missing", "setup": SETUP}).status_code == 401
    assert api.patch("/sessions/missing", json={"symptoms": {"notes": "not permitted"}}).status_code == 401
    assert api.post("/videos", data={"request_id": "upload"}, files={"file": ("test.mp4", b"abc", "video/mp4")}).status_code == 401
    assert api.post("/auth/logout").status_code == 401
    assert api.request("DELETE", "/auth/me", json={"current_password": PASSWORD}).status_code == 401
    assert api.get("/auth/me", headers={"Authorization": "Bearer invalid-token"}).status_code == 401


def test_member_b_cannot_read_modify_replay_or_link_member_a_objects(api, members):
    a, b = members
    video = seed_video(api, a["user"]["id"])
    own_b_video = seed_video(api, b["user"]["id"], "video-b")
    analysis = api.post("/analyses", json={"request_id": "analysis-a", "video_id": video, "setup": SETUP}, headers=headers(a)).json()
    complete_analysis(api, analysis["id"])
    session = api.post("/sessions", json=record_payload(video_id=video, analysis_id=analysis["id"]), headers=headers(a)).json()
    for path in (f"/sessions/{session['id']}", f"/analyses/{analysis['id']}", f"/analyses/{analysis['id']}/frames.csv",
                 f"/videos/{video}/playback", f"/videos/{video}/thumbnail"):
        permitted = api.get(path, headers=headers(a))
        assert permitted.status_code == 200, path
        assert "no-store" in permitted.headers["Cache-Control"], path
        assert "Authorization" in permitted.headers["Vary"], path
        assert api.get(path, headers=headers(b)).status_code == 404, path
    assert api.patch(f"/sessions/{session['id']}", json={"symptoms": {"notes": "overwrite"}}, headers=headers(b)).status_code == 404
    assert api.post("/analyses", json={"request_id": "stolen-video", "video_id": video, "setup": SETUP}, headers=headers(b)).status_code == 404
    assert api.post("/sessions", json=record_payload("stolen-link", video_id=own_b_video, analysis_id=analysis["id"]), headers=headers(b)).status_code == 404
    own_b_session = api.post("/sessions", json=record_payload("record-b", video_id=own_b_video,
        captured_at="2026-11-03T10:00:00+09:00"), headers=headers(b)).json()
    assert api.patch(f"/sessions/{own_b_session['id']}", json={"analysis_id": analysis["id"]}, headers=headers(b)).status_code == 404
    assert [item["id"] for item in api.get("/sessions", headers=headers(b)).json()["items"]] == [own_b_session["id"]]
    for format_ in ("pdf", "csv"):
        # Filtering by a date containing only A must not reveal A's report.
        assert api.get(f"/reports?format={format_}&date_from=2026-11-02&date_to=2026-11-02&participant_id={session['participant_id']}", headers=headers(b)).status_code == 404


def test_lists_reports_and_internal_participants_always_follow_authenticated_member(api, members, monkeypatch):
    import backend.reports as reports

    a, b = members
    first = api.post("/sessions", json=record_payload("record-a", symptoms={"notes": "ONLY-A"}), headers=headers(a)).json()
    second = api.post("/sessions", json=record_payload("record-b", symptoms={"notes": "ONLY-B"}), headers=headers(b)).json()
    assert first["participant_id"] != second["participant_id"]
    queried = api.get(f"/sessions?participant_id={first['participant_id']}", headers=headers(b)).json()
    assert queried["total"] == 1
    assert queried["items"][0]["id"] == second["id"]
    csv_response = api.get(f"/reports?format=csv&participant_id={first['participant_id']}", headers=headers(b))
    assert csv_response.status_code == 200
    assert "ONLY-B" in csv_response.content.decode("utf-8-sig")
    assert "ONLY-A" not in csv_response.content.decode("utf-8-sig")
    captured = []
    monkeypatch.setattr(reports, "export_pdf", lambda records, directory: captured.extend(records) or b"%PDF-placeholder")
    assert api.get(f"/reports?format=pdf&participant_id={first['participant_id']}", headers=headers(b)).status_code == 200
    assert [item["id"] for item in captured] == [second["id"]]
    for injected in ({"participant_id": first["participant_id"]}, {"owner_user_id": a["user"]["id"]}):
        assert api.post("/sessions", json=record_payload("injected", **injected), headers=headers(b)).status_code == 422


def test_cross_member_idempotency_collisions_never_return_other_members_results(api, members, monkeypatch):
    import backend.main as module

    a, b = members

    def prepare(source, target, name):
        target.mkdir()
        source.rename(target / "original.mp4")
        return {"original_filename": name, "original_file": "original.mp4", "duration_seconds": 1,
                "width": 100, "height": 100, "rotation": 0, "size_bytes": 3}

    monkeypatch.setattr(module, "validate_and_prepare", prepare)
    fields = {"request_id": "same-upload"}
    upload = api.post("/videos", headers=headers(a), data=fields, files={"file": ("a.mp4", b"abc", "video/mp4")})
    assert upload.status_code == 201
    collision = api.post("/videos", headers=headers(b), data=fields, files={"file": ("a.mp4", b"abc", "video/mp4")})
    assert collision.status_code == 404
    assert upload.json()["id"] not in collision.text
    own_b = seed_video(api, b["user"]["id"], "video-b")
    analysis_body = {"request_id": "same-analysis", "video_id": upload.json()["id"], "setup": SETUP}
    analysis = api.post("/analyses", json=analysis_body, headers=headers(a)).json()
    assert api.post("/analyses", json={**analysis_body, "video_id": own_b}, headers=headers(b)).status_code == 404
    saved = api.post("/sessions", json=record_payload("same-record"), headers=headers(a)).json()
    assert api.post("/sessions", json=record_payload("same-record"), headers=headers(b)).status_code == 404
    assert api.get(f"/analyses/{analysis['id']}", headers=headers(a)).status_code == 200
    assert api.get(f"/sessions/{saved['id']}", headers=headers(a)).status_code == 200
    assert (api.app.state.data_dir / "videos" / upload.json()["id"] / "original.mp4").read_bytes() == b"abc"


def test_unowned_legacy_objects_are_not_claimed_by_registration(api):
    video = seed_video(api, None, "legacy-video")
    root = api.app.state.data_dir
    with db.transaction(root) as connection:
        connection.execute("INSERT INTO participants (id,created_at) VALUES (?,?)", ("legacy-participant", db.now()))
        connection.execute("INSERT INTO analyses (id,request_id,request_hash,video_id,setup,status,progress,created_at,updated_at) VALUES (?,?,?,?,?,'queued',0,?,?)",
                           ("legacy-analysis", "legacy-analysis", "hash", video, db.encode(SETUP), db.now(), db.now()))
        connection.execute("INSERT INTO sessions (id,request_id,request_hash,participant_id,captured_at,movement_id,setup,symptoms,video_id,analysis_id,protocol_version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                           ("legacy-session", "legacy-session", "hash", "legacy-participant", "2026-10-31T10:00:00+09:00", "shoulder_flexion",
                            db.encode(SETUP), db.encode({"notes": "preserve"}), video, "legacy-analysis", "upper-body-side-v2", db.now(), db.now()))
    account = register(api, nickname="legacy-participant")
    assert api.get("/sessions", headers=headers(account)).json()["total"] == 0
    for path in ("/sessions/legacy-session", "/analyses/legacy-analysis", "/videos/legacy-video/playback", "/videos/legacy-video/thumbnail"):
        assert api.get(path, headers=headers(account)).status_code == 404
    with db.reader(root) as connection:
        assert connection.execute("SELECT owner_user_id FROM sessions WHERE id='legacy-session'").fetchone()[0] is None
        assert connection.execute("SELECT owner_user_id FROM videos WHERE id='legacy-video'").fetchone()[0] is None
    assert (root / "videos" / video / "original.mp4").read_bytes() == b"video"
