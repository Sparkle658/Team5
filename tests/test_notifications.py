"""Completion inbox/outbox integration with temporary DBs and fake push transport."""
import pytest
from fastapi.testclient import TestClient

from backend import db
from backend.main import create_app
from backend.notifications import DeliveryError, NotificationService, reconcile

PASSWORD = "notification test password"
SETUP = {"side": "right", "facing_direction": "right", "capture_protocol": "upper-body-side-comfort-v1"}
DEVICE = {"installation_id": "installation-111", "expo_push_token": "ExpoPushToken[test-device-111]", "platform": "android"}


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(tmp_path, start_notifications=False)) as client:
        yield client


def register(api, suffix="one"):
    response = api.post("/auth/register", json={"email": f"{suffix}@example.com", "nickname": suffix, "password": PASSWORD})
    assert response.status_code == 201
    value = response.json()
    api.headers["Authorization"] = f"Bearer {value['token']}"
    return value


def login_as(api, account):
    api.headers["Authorization"] = f"Bearer {account['token']}"


def seed_analysis(api, owner, suffix="one"):
    video_id = f"video-{suffix}"
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("""INSERT INTO videos
            (id,request_id,request_hash,metadata,created_at,owner_user_id) VALUES (?,?,?,?,?,?)""",
            (video_id, video_id, "seed", db.encode({"original_filename": "private-patient-video.mp4",
             "duration_seconds": 12, "width": 576, "height": 1024, "rotation": 0, "size_bytes": 123}), db.now(), owner))
    response = api.post("/analyses", json={"request_id": f"analysis-{suffix}", "video_id": video_id, "setup": SETUP})
    assert response.status_code == 202, response.text
    return response.json()


def save_record(api, analysis, suffix="one"):
    payload = {"request_id": f"save-{suffix}", "captured_at": "2026-11-08", "setup": SETUP,
               "video_id": analysis["video_id"], "analysis_id": analysis["id"],
               "symptoms": {"notes": "private pain details", "pain_before": 4}}
    response = api.post("/sessions", json=payload)
    assert response.status_code == 201, response.text
    return response.json(), payload


def finish(api, analysis, status="completed"):
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET status=?,progress=1,updated_at=? WHERE id=?", (status, db.now(), analysis["id"]))


def events(api):
    response = api.get("/notifications")
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    return response.json()


class Transport:
    def __init__(self):
        self.sent = []
        self.receipts = []
        self.send_result = {"status": "ok", "id": "ticket-1"}
        self.receipt_result = {"status": "ok"}

    def send(self, payload):
        self.sent.append(payload)
        if isinstance(self.send_result, Exception):
            raise self.send_result
        return self.send_result

    def receipt(self, ticket):
        self.receipts.append(ticket)
        if isinstance(self.receipt_result, Exception):
            raise self.receipt_result
        return self.receipt_result


def ready_delivery(api):
    account = register(api)
    analysis = seed_analysis(api, account["user"]["id"])
    record, _ = save_record(api, analysis)
    assert api.put("/notification-devices", json=DEVICE).status_code == 200
    finish(api, analysis)
    transport = Transport()
    return account, analysis, record, transport, NotificationService(api.app.state.data_dir, transport)


@pytest.mark.parametrize("status", ["queued", "processing"])
def test_save_does_not_wait_for_analysis_and_completion_is_once(api, status):
    account = register(api)
    analysis = seed_analysis(api, account["user"]["id"])
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET status=? WHERE id=?", (status, analysis["id"]))
    record, payload = save_record(api, analysis)
    assert record["analysis"]["status"] == status
    assert events(api)["items"] == []
    finish(api, analysis)
    first = events(api)
    assert first["unread_count"] == 1
    event = first["items"][0]
    assert event["session_id"] == record["id"] and event["status"] == "completed"
    assert api.post("/sessions", json=payload).json()["id"] == record["id"]
    assert events(api) == first
    marked = api.post(f"/notifications/{event['id']}/read")
    assert marked.status_code == 200 and marked.json()["read_at"]
    assert api.post(f"/notifications/{event['id']}/read").json()["read_at"] == marked.json()["read_at"]
    assert events(api) == {"items": [], "unread_count": 0}


@pytest.mark.parametrize("status", ["completed", "failed"])
def test_completed_before_save_still_creates_event_and_preserves_record(api, status):
    account = register(api)
    analysis = seed_analysis(api, account["user"]["id"])
    finish(api, analysis, status)
    assert events(api)["items"] == []
    record, _ = save_record(api, analysis)
    assert events(api)["items"][0]["status"] == status
    assert api.get(f"/sessions/{record['id']}").json()["symptoms"]["notes"] == "private pain details"


def test_inbox_owner_auth_and_read_isolation(api):
    first = register(api)
    analysis = seed_analysis(api, first["user"]["id"])
    save_record(api, analysis)
    finish(api, analysis)
    event = events(api)["items"][0]
    register(api, "two")
    assert events(api)["items"] == []
    assert api.post(f"/notifications/{event['id']}/read").status_code == 404
    api.headers.pop("Authorization")
    assert api.get("/notifications").status_code == 401
    assert api.put("/notification-devices", json=DEVICE).status_code == 401


def test_historical_completed_records_are_not_notified_on_migration(api):
    account = register(api)
    analysis = seed_analysis(api, account["user"]["id"])
    record, _ = save_record(api, analysis)
    finish(api, analysis)
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("UPDATE sessions SET created_at='2000-01-01' WHERE id=?", (record["id"],))
        connection.execute("UPDATE analyses SET updated_at='2000-01-01' WHERE id=?", (analysis["id"],))
        original = connection.execute("SELECT applied_at FROM schema_migrations WHERE version=2").fetchone()[0]
    db.initialize(api.app.state.data_dir)
    assert events(api)["items"] == []
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT applied_at FROM schema_migrations WHERE version=2").fetchone()[0] == original
    # Newly saved link to an existing result does notify.
    save_record(api, analysis, "new-link")
    assert events(api)["unread_count"] == 1


def test_push_is_generic_and_ticket_requires_later_receipt(api):
    account, analysis, record, transport, service = ready_delivery(api)
    service.tick()
    assert len(transport.sent) == 1 and transport.receipts == []
    payload = transport.sent[0]
    assert payload["data"]["session_id"] == record["id"]
    assert payload["data"]["owner_user_id"] == account["user"]["id"]
    assert "private" not in db.encode(payload) and "pain" not in db.encode(payload)
    with db.transaction(api.app.state.data_dir) as connection:
        row = connection.execute("SELECT * FROM notification_deliveries").fetchone()
        assert row["state"] == "receipt"
        connection.execute("UPDATE notification_deliveries SET next_attempt_at=0")
    service.tick()
    assert transport.receipts == ["ticket-1"] and len(transport.sent) == 1
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT state FROM notification_deliveries").fetchone()[0] == "delivered"


@pytest.mark.parametrize("invalidate", ["logout", "expire", "read"])
def test_revoked_expired_or_read_events_do_not_push(api, invalidate):
    _, _, _, transport, service = ready_delivery(api)
    event = events(api)["items"][0]
    if invalidate == "logout":
        assert api.post("/auth/logout").status_code == 204
    elif invalidate == "expire":
        with db.transaction(api.app.state.data_dir) as connection:
            connection.execute("UPDATE auth_sessions SET expires_at=0")
    else:
        assert api.post(f"/notifications/{event['id']}/read").status_code == 200
    service.tick()
    assert transport.sent == []


def test_device_switch_cannot_send_previous_accounts_event(api):
    first, _, _, transport, service = ready_delivery(api)
    events(api)  # Prepare the old-account outbox before switching.
    second = register(api, "two")
    assert api.put("/notification-devices", json=DEVICE).status_code == 200
    service.tick()
    assert transport.sent == []
    login_as(api, first)
    assert api.delete(f"/notification-devices/{DEVICE['installation_id']}").status_code == 204
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT owner_user_id FROM notification_devices").fetchone()[0] == second["user"]["id"]


def test_push_failure_retries_without_losing_saved_record_or_inbox(api):
    _, _, record, transport, service = ready_delivery(api)
    transport.send_result = DeliveryError("push_connection_failed")
    service.tick()
    service.tick()
    assert len(transport.sent) == 1
    assert events(api)["unread_count"] == 1
    assert api.get(f"/sessions/{record['id']}").status_code == 200
    transport.send_result = {"status": "ok", "id": "ticket-2"}
    with db.transaction(api.app.state.data_dir) as connection:
        connection.execute("UPDATE notification_deliveries SET next_attempt_at=0")
    service.tick()
    assert len(transport.sent) == 2


@pytest.mark.parametrize("when", ["ticket", "receipt"])
def test_device_not_registered_stops_future_sends(api, when):
    _, _, _, transport, service = ready_delivery(api)
    invalid = {"status": "error", "message": "private push address", "details": {"error": "DeviceNotRegistered"}}
    if when == "ticket":
        transport.send_result = invalid
    else:
        service.tick()
        transport.receipt_result = invalid
        with db.transaction(api.app.state.data_dir) as connection:
            connection.execute("UPDATE notification_deliveries SET next_attempt_at=0")
    service.tick()
    with db.reader(api.app.state.data_dir) as connection:
        assert connection.execute("SELECT count(*) FROM notification_devices").fetchone()[0] == 0
        assert connection.execute("SELECT count(*) FROM notification_deliveries").fetchone()[0] == 0
    assert events(api)["unread_count"] == 1


def test_two_dispatchers_cannot_claim_same_delivery(api):
    _, _, _, transport, service = ready_delivery(api)
    reconcile(api.app.state.data_dir)
    first = service._claim()
    assert first and not first.get("skipped")
    second = NotificationService(api.app.state.data_dir, transport)
    assert second._claim() is None
    service._deliver(first)
    assert len(transport.sent) == 1


def test_logout_after_claim_is_rechecked_before_push(api):
    _, _, _, transport, service = ready_delivery(api)
    reconcile(api.app.state.data_dir)
    claimed = service._claim()
    assert api.post("/auth/logout").status_code == 204
    service._deliver(claimed)
    assert transport.sent == []


def test_withdrawal_cascades_notifications_devices_but_keeps_record(api):
    _, _, record, _, _ = ready_delivery(api)
    events(api)
    response = api.request("DELETE", "/auth/me", json={"current_password": PASSWORD})
    assert response.status_code == 204, response.text
    with db.reader(api.app.state.data_dir) as connection:
        for table in ("notifications", "notification_devices", "notification_deliveries"):
            assert connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0
        assert connection.execute("SELECT owner_user_id FROM sessions WHERE id=?", (record["id"],)).fetchone()[0] is None


@pytest.mark.parametrize("change", [{"expo_push_token": "https://attacker.invalid"}, {"platform": "web"},
                                  {"installation_id": "short"}, {"owner_user_id": "other"}])
def test_device_registration_validates_shape(api, change):
    register(api)
    assert api.put("/notification-devices", json={**DEVICE, **change}).status_code == 422
