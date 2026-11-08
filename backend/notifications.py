"""Durable member-scoped completion inbox and a bounded Expo push outbox.

Push is an optional delivery channel; saving, analysis and the inbox do not depend
on push credentials or network access. No symptom, angle, filename or email leaves
the server in a push message. Delivery tickets are not treated as phone receipts.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request as URLRequest, urlopen
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from backend import db
from backend.auth import CurrentMember, assert_current_member, current_member
from backend.schemas import NotificationDevice, NotificationListResponse, NotificationResponse

router = APIRouter(tags=["notifications"])
COPY = {
    "completed": ("분석이 완료됐어요", "저장한 기록에서 결과를 확인해 주세요."),
    "failed": ("분석을 다시 시도해 주세요", "입력한 기록은 저장되어 있어요. 기록에서 다시 시도해 주세요."),
}
RECEIPT_DELAY = 15 * 60
MAX_ATTEMPTS = 7


def public(row) -> dict:
    title, body = COPY[row["status"]]
    return {key: row[key] for key in ("id", "session_id", "analysis_id", "status", "created_at", "read_at")} | {
        "title": title, "body": body,
    }


def reconcile(storage: Path) -> None:
    """Cover completion before/after saving, restarts and a worker crash after commit."""
    with db.transaction(storage) as connection:
        epoch = connection.execute("SELECT applied_at FROM schema_migrations WHERE version=2").fetchone()[0]
        rows = connection.execute("""SELECT s.id AS session_id,s.owner_user_id,s.analysis_id,a.status
            FROM sessions s JOIN analyses a ON a.id=s.analysis_id JOIN videos v ON v.id=a.video_id
            WHERE s.owner_user_id IS NOT NULL AND v.owner_user_id=s.owner_user_id
            AND a.status IN ('completed','failed') AND (s.created_at>=? OR a.updated_at>=?)
            AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.session_id=s.id
                AND n.analysis_id=a.id AND n.status=a.status)""", (epoch, epoch)).fetchall()
        for row in rows:
            connection.execute("""INSERT OR IGNORE INTO notifications
                (id,owner_user_id,session_id,analysis_id,status,created_at) VALUES (?,?,?,?,?,?)""",
                (str(uuid.uuid4()), row["owner_user_id"], row["session_id"], row["analysis_id"], row["status"], db.now()))
        pairs = connection.execute("""SELECT n.id AS notification_id,d.id AS device_id
            FROM notifications n JOIN sessions s ON s.id=n.session_id AND s.analysis_id=n.analysis_id
            JOIN notification_devices d ON d.owner_user_id=n.owner_user_id
            JOIN auth_sessions auth ON auth.token_hash=d.auth_token_hash AND auth.user_id=d.owner_user_id
            WHERE n.read_at IS NULL AND auth.revoked_at IS NULL AND auth.expires_at>?
            AND NOT EXISTS (SELECT 1 FROM notification_deliveries q
                WHERE q.notification_id=n.id AND q.device_id=d.id)""", (time.time(),)).fetchall()
        for row in pairs:
            connection.execute("""INSERT OR IGNORE INTO notification_deliveries
                (id,notification_id,device_id) VALUES (?,?,?)""",
                (str(uuid.uuid4()), row["notification_id"], row["device_id"]))


@router.get("/notifications", response_model=NotificationListResponse)
def list_notifications(request: Request, unread_only: bool = True,
                       limit: int = Query(50, ge=1, le=100), member: CurrentMember = Depends(current_member)):
    storage = request.app.state.data_dir
    reconcile(storage)
    with db.reader(storage) as connection:
        assert_current_member(connection, member)
        where = "n.owner_user_id=? AND s.owner_user_id=n.owner_user_id AND s.analysis_id=n.analysis_id"
        source = "notifications n JOIN sessions s ON s.id=n.session_id"
        unread_count = connection.execute(f"SELECT count(*) FROM {source} WHERE {where} AND n.read_at IS NULL",
                                          (member.id,)).fetchone()[0]
        rows = connection.execute(f"SELECT n.* FROM {source} WHERE {where}"
                                  + (" AND n.read_at IS NULL" if unread_only else "")
                                  + " ORDER BY n.created_at DESC,n.id DESC LIMIT ?", (member.id, limit)).fetchall()
    return {"items": [public(row) for row in rows], "unread_count": unread_count}


@router.post("/notifications/{notification_id}/read", response_model=NotificationResponse)
def read_notification(notification_id: str, request: Request, member: CurrentMember = Depends(current_member)):
    with db.transaction(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        row = connection.execute("SELECT * FROM notifications WHERE id=? AND owner_user_id=?",
                                 (notification_id, member.id)).fetchone()
        if row is None:
            raise HTTPException(404, "알림을 찾을 수 없어요.")
        connection.execute("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=?", (db.now(), notification_id))
        return public(connection.execute("SELECT * FROM notifications WHERE id=?", (notification_id,)).fetchone())


@router.put("/notification-devices")
def register_device(payload: NotificationDevice, request: Request, member: CurrentMember = Depends(current_member)):
    with db.transaction(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        existing = connection.execute("SELECT * FROM notification_devices WHERE installation_id=?",
                                      (payload.installation_id,)).fetchone()
        # An installation/token belongs to exactly one active login. Replacing
        # the row also discards old-account deliveries via ON DELETE CASCADE.
        if existing and all(existing[key] == value for key, value in (
            ("owner_user_id", member.id), ("auth_token_hash", member.token_hash),
            ("expo_push_token", payload.expo_push_token), ("platform", payload.platform),
        )):
            connection.execute("UPDATE notification_devices SET updated_at=? WHERE id=?", (db.now(), existing["id"]))
        else:
            connection.execute("DELETE FROM notification_devices WHERE installation_id=? OR expo_push_token=?",
                               (payload.installation_id, payload.expo_push_token))
            stamp = db.now()
            connection.execute("""INSERT INTO notification_devices
                (id,installation_id,owner_user_id,auth_token_hash,expo_push_token,platform,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?)""", (str(uuid.uuid4()), payload.installation_id, member.id,
                member.token_hash, payload.expo_push_token, payload.platform, stamp, stamp))
    return {"installation_id": payload.installation_id, "registered": True}


@router.delete("/notification-devices/{installation_id}", status_code=204)
def remove_device(installation_id: str, request: Request, member: CurrentMember = Depends(current_member)):
    with db.transaction(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        # A delayed logout from a previous session must not unregister a new login.
        connection.execute("""DELETE FROM notification_devices
            WHERE installation_id=? AND owner_user_id=? AND auth_token_hash=?""",
            (installation_id, member.id, member.token_hash))
    return Response(status_code=204)


class DeliveryError(Exception):
    def __init__(self, code: str, retryable: bool = True):
        self.code, self.retryable = code, retryable
        super().__init__(code)


class ExpoTransport:
    """Fixed HTTPS destinations; no request data or upstream error messages logged."""
    def _post(self, endpoint: str, payload: dict) -> dict:
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        access_token = os.environ.get("TEAM5_EXPO_ACCESS_TOKEN")
        if access_token:
            headers["Authorization"] = f"Bearer {access_token}"
        request = URLRequest("https://exp.host/--/api/v2/push/" + endpoint,
                             data=json.dumps(payload).encode(), headers=headers, method="POST")
        try:
            with urlopen(request, timeout=8) as response:
                result = json.loads(response.read(65537))
        except HTTPError as exc:
            raise DeliveryError(f"http_{exc.code}", exc.code == 429 or exc.code >= 500) from None
        except (URLError, TimeoutError, OSError, ValueError):
            raise DeliveryError("push_connection_failed") from None
        if not isinstance(result, dict) or not isinstance(result.get("data"), dict):
            raise DeliveryError("push_response_invalid")
        return result["data"]

    def send(self, payload: dict) -> dict:
        return self._post("send", payload)

    def receipt(self, ticket: str) -> dict | None:
        return self._post("getReceipts", {"ids": [ticket]}).get(ticket)


def push_payload(row: dict) -> dict:
    title, body = COPY[row["status"]]
    return {"to": row["expo_push_token"], "title": title, "body": body, "sound": "default",
            "channelId": "analysis-completion", "ttl": 86400,
            "data": {"notification_id": row["notification_id"], "session_id": row["session_id"],
                     "analysis_id": row["analysis_id"], "owner_user_id": row["owner_user_id"], "status": row["status"]}}


class NotificationService:
    """One bounded dispatcher thread per API process; DB leases serialize workers."""
    def __init__(self, storage: Path, transport=None):
        self.storage = storage
        self.transport = transport or ExpoTransport()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, daemon=True, name="completion-notifications")
        self._thread.start()

    def shutdown(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=1)

    def _loop(self) -> None:
        while not self._stop.wait(3):
            try:
                self.tick()
            except Exception:
                # Retry reconciliation on the next tick; never stop API/analysis
                # or print exceptions that might include a push address.
                continue

    def _claim(self) -> dict | None:
        now = time.time()
        with db.transaction(self.storage) as connection:
            row = connection.execute("""SELECT q.*,n.session_id,n.analysis_id,n.status,n.owner_user_id,
                n.read_at,d.expo_push_token,auth.revoked_at,auth.expires_at,
                auth.user_id AS login_owner,d.owner_user_id AS device_owner,s.analysis_id AS current_analysis
                FROM notification_deliveries q JOIN notifications n ON n.id=q.notification_id
                JOIN notification_devices d ON d.id=q.device_id JOIN auth_sessions auth ON auth.token_hash=d.auth_token_hash
                JOIN sessions s ON s.id=n.session_id
                WHERE q.next_attempt_at<=? AND
                    (q.state IN ('pending','receipt') OR (q.state IN ('sending','checking') AND q.lease_until<?))
                ORDER BY q.next_attempt_at,q.id LIMIT 1""", (now, now)).fetchone()
            if row is None:
                return None
            value = dict(row)
            receipt = bool(row["ticket_id"])
            permitted = (row["revoked_at"] is None and row["expires_at"] > now
                         and row["owner_user_id"] == row["device_owner"] == row["login_owner"]
                         and row["analysis_id"] == row["current_analysis"])
            if not permitted or (not receipt and row["read_at"] is not None):
                connection.execute("UPDATE notification_deliveries SET state='skipped',lease_token=NULL WHERE id=?", (row["id"],))
                return {"skipped": True}
            lease = str(uuid.uuid4())
            connection.execute("UPDATE notification_deliveries SET state=?,lease_until=?,lease_token=? WHERE id=?",
                               ("checking" if receipt else "sending", now + 30, lease, row["id"]))
            value.update(lease_token=lease, receipt=receipt)
            return value

    def _update(self, row: dict, state: str, *, error: str | None = None, ticket: str | None = None,
                ticket_at: float | None = None, delay: float = 0, attempts: int | None = None) -> None:
        with db.transaction(self.storage) as connection:
            connection.execute("""UPDATE notification_deliveries
                SET state=?,error_code=?,ticket_id=?,ticket_at=?,next_attempt_at=?,attempts=?,lease_until=0,lease_token=NULL
                WHERE id=? AND lease_token=?""",
                (state, error, ticket, ticket_at, time.time() + delay,
                 attempts if attempts is not None else row["attempts"], row["id"], row["lease_token"]))

    def _failure(self, row: dict, error: DeliveryError) -> None:
        count = row["attempts"] + 1
        retry = error.retryable and count < MAX_ATTEMPTS
        state = ("receipt" if row["receipt"] else "pending") if retry else "failed"
        self._update(row, state, error=error.code, attempts=count,
                     ticket=row["ticket_id"] if row["receipt"] else None,
                     ticket_at=row["ticket_at"] if row["receipt"] else None,
                     delay=min(3600, 10 * 2 ** count) if retry else 0)

    def _deliver(self, row: dict) -> None:
        try:
            # A logout, account switch or read may happen after claiming a job.
            # Recheck immediately before handing a message to the push service.
            with db.reader(self.storage) as connection:
                eligible = connection.execute("""SELECT 1 FROM notification_deliveries q
                    JOIN notifications n ON n.id=q.notification_id
                    JOIN notification_devices d ON d.id=q.device_id
                    JOIN auth_sessions auth ON auth.token_hash=d.auth_token_hash
                    JOIN sessions s ON s.id=n.session_id
                    WHERE q.id=? AND q.lease_token=? AND auth.revoked_at IS NULL AND auth.expires_at>?
                    AND auth.user_id=d.owner_user_id AND d.owner_user_id=n.owner_user_id
                    AND s.owner_user_id=n.owner_user_id AND s.analysis_id=n.analysis_id
                    AND (? OR n.read_at IS NULL)""",
                    (row["id"], row["lease_token"], time.time(), row["receipt"])).fetchone()
            if eligible is None:
                self._update(row, "skipped")
                return
            result = self.transport.receipt(row["ticket_id"]) if row["receipt"] else self.transport.send(push_payload(row))
            if row["receipt"] and result is None:
                if time.time() - row["ticket_at"] >= 24 * 3600:
                    self._update(row, "failed", error="receipt_expired")
                else:
                    self._update(row, "receipt", ticket=row["ticket_id"], ticket_at=row["ticket_at"], delay=RECEIPT_DELAY)
                return
            if not isinstance(result, dict) or result.get("status") not in ("ok", "error"):
                raise DeliveryError("push_response_invalid")
            if result["status"] == "ok":
                if row["receipt"]:
                    self._update(row, "delivered", ticket=row["ticket_id"], ticket_at=row["ticket_at"])
                elif isinstance(result.get("id"), str) and 0 < len(result["id"]) <= 200:
                    self._update(row, "receipt", ticket=result["id"], ticket_at=time.time(), delay=RECEIPT_DELAY)
                else:
                    raise DeliveryError("push_ticket_missing")
                return
            code = (result.get("details") or {}).get("error")
            if code == "DeviceNotRegistered":
                with db.transaction(self.storage) as connection:
                    connection.execute("DELETE FROM notification_devices WHERE id=? AND expo_push_token=?",
                                       (row["device_id"], row["expo_push_token"]))
                return
            known = code if code in {"MessageRateExceeded", "MessageTooBig", "MismatchSenderId", "InvalidCredentials"} else "push_rejected"
            # A transient provider rejection needs a new send, not another read
            # of the same permanently rejected receipt.
            if known == "MessageRateExceeded" and row["receipt"]:
                row = {**row, "receipt": False, "ticket_id": None, "ticket_at": None}
            raise DeliveryError(known, known == "MessageRateExceeded")
        except DeliveryError as error:
            self._failure(row, error)
        except Exception:
            self._failure(row, DeliveryError("push_response_invalid"))

    def tick(self) -> None:
        reconcile(self.storage)
        # Bound both work and external concurrency; API event loop never waits.
        for _ in range(10):
            if self._stop.is_set():
                return
            row = self._claim()
            if row is None:
                return
            if not row.get("skipped"):
                self._deliver(row)
