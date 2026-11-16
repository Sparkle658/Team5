"""Internal-study member authentication. No email verification is implied."""
from __future__ import annotations

import hashlib
import secrets
import sqlite3
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash

from backend import db
from backend.schemas import (AccountWithdrawal, LoginRequest, LoginResponse, MemberResponse, PasswordChange,
                             PeerProfile, PeerProfileResponse, ProfilePatch, RegisterRequest)

SESSION_SECONDS = 30 * 24 * 60 * 60
PASSWORD_HASH = PasswordHash.recommended()
bearer = HTTPBearer(auto_error=False)
router = APIRouter(prefix="/auth", tags=["members"])


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def user_public(row) -> dict:
    return {key: row[key] for key in ("id", "email", "nickname")}


@dataclass(frozen=True)
class CurrentMember:
    id: str
    participant_id: str
    token_hash: str


def unauthorized() -> HTTPException:
    return HTTPException(401, "로그인이 필요하거나 로그인 유지 기간이 끝났어요.",
                         headers={"WWW-Authenticate": "Bearer"})


def assert_current_member(connection, member: CurrentMember):
    """Recheck inside the write transaction, after any expensive file/hash work.

    Authentication dependencies run before endpoint work. An account may withdraw
    or revoke a session in between; that earlier authorization must not create new
    member records or restore access after withdrawal.
    """
    row = connection.execute("""SELECT u.* FROM users u JOIN auth_sessions s ON s.user_id=u.id
        WHERE u.id=? AND s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?""",
        (member.id, member.token_hash, time.time())).fetchone()
    if row is None:
        raise unauthorized()
    return row


def current_member(request: Request,
                   credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> CurrentMember:
    if not credentials or credentials.scheme.lower() != "bearer" or len(credentials.credentials) > 256:
        raise unauthorized()
    digest = token_hash(credentials.credentials)
    with db.reader(request.app.state.data_dir) as connection:
        row = connection.execute("""SELECT u.id,u.participant_id FROM users u
            JOIN auth_sessions s ON s.user_id=u.id
            WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?""",
            (digest, time.time())).fetchone()
    if row is None:
        raise unauthorized()
    return CurrentMember(row["id"], row["participant_id"], digest)


def issue_session(connection, user) -> dict:
    token = secrets.token_urlsafe(32)
    issued = time.time()
    expires = issued + SESSION_SECONDS
    connection.execute("INSERT INTO auth_sessions (token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)",
                       (token_hash(token), user["id"], issued, expires))
    return {"user": user_public(user), "token": token,
            "expires_at": datetime.fromtimestamp(expires, timezone.utc).isoformat()}


def revoke_all(connection, user_id: str) -> None:
    connection.execute("UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
                       (time.time(), user_id))


def reserve_attempt(storage: Path, request: Request, kind: str, email: str) -> str:
    """Reserve before hashing so parallel failed requests cannot evade the limit.

    Only the socket peer is trusted. Forwarded headers are not accepted as proof
    of client IP; a future trusted-proxy deployment needs an explicit policy.
    Successful logins remove their own reservations; registration counts all tries.
    """
    peer = request.client.host if request.client else "unknown"
    now = time.time()
    attempt_id = str(uuid.uuid4())
    buckets = [(f"ip:{peer}", 10, 3600)] if kind == "register" else [
        (f"member:{peer}:{email}", 5, 900), (f"ip:{peer}", 20, 900)]
    with db.transaction(storage) as connection:
        connection.execute("DELETE FROM auth_attempts WHERE occurred_at<?", (now - 3600,))
        for key, limit, seconds in buckets:
            bucket = hashlib.sha256(key.encode()).hexdigest()
            count = connection.execute("SELECT count(*) FROM auth_attempts WHERE kind=? AND bucket=? AND occurred_at>?",
                                       (kind, bucket, now - seconds)).fetchone()[0]
            if count >= limit:
                raise HTTPException(429, "시도가 많아요. 잠시 후 다시 시도해 주세요.",
                                    headers={"Retry-After": str(seconds)})
        for key, _, _ in buckets:
            connection.execute("INSERT INTO auth_attempts VALUES (?,?,?,?)",
                               (attempt_id, kind, hashlib.sha256(key.encode()).hexdigest(), now))
    return attempt_id


@lru_cache(maxsize=1)
def dummy_password_hash() -> str:
    # Not an account/password fallback. Unknown emails still incur a real hash check.
    return PASSWORD_HASH.hash("Team5 non-account timing comparison only")


@router.post("/register", status_code=201, response_model=LoginResponse)
def register(payload: RegisterRequest, request: Request):
    storage = request.app.state.data_dir
    email = str(payload.email).lower()
    reserve_attempt(storage, request, "register", email)
    hashed = PASSWORD_HASH.hash(payload.password.get_secret_value())
    member_id, participant_id, timestamp = str(uuid.uuid4()), f"M-{uuid.uuid4()}", db.now()
    try:
        with db.transaction(storage) as connection:
            if connection.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                raise HTTPException(409, "이미 가입된 이메일이에요.")
            connection.execute("INSERT INTO participants (id,created_at) VALUES (?,?)", (participant_id, timestamp))
            connection.execute("""INSERT INTO users
                (id,email,nickname,password_hash,participant_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)""",
                (member_id, email, payload.nickname, hashed, participant_id, timestamp, timestamp))
            if payload.birth_year is not None:
                connection.execute("""INSERT INTO member_peer_profiles
                    (user_id,birth_year,sex,updated_at) VALUES (?,?,?,?)""",
                    (member_id, payload.birth_year, payload.sex, timestamp))
            return issue_session(connection, {"id": member_id, "email": email, "nickname": payload.nickname})
    except sqlite3.IntegrityError as exc:
        # Covers simultaneous registration of the same canonical email.
        raise HTTPException(409, "이미 가입된 이메일이에요.") from exc


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest, request: Request):
    storage = request.app.state.data_dir
    email = str(payload.email).lower()
    attempt = reserve_attempt(storage, request, "login", email)
    with db.reader(storage) as connection:
        row = connection.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    hashed = row["password_hash"] if row else dummy_password_hash()
    valid = PASSWORD_HASH.verify(payload.password.get_secret_value(), hashed)
    if not row or not valid:
        raise HTTPException(401, "이메일 또는 비밀번호가 올바르지 않아요.", headers={"WWW-Authenticate": "Bearer"})
    with db.transaction(storage) as connection:
        current = connection.execute("SELECT * FROM users WHERE id=?", (row["id"],)).fetchone()
        if current is None or current["password_hash"] != hashed:
            raise HTTPException(401, "이메일 또는 비밀번호가 올바르지 않아요.")
        connection.execute("DELETE FROM auth_attempts WHERE id=?", (attempt,))
        return issue_session(connection, current)


@router.post("/logout", status_code=204)
def logout(request: Request, member: CurrentMember = Depends(current_member)):
    with db.transaction(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        connection.execute("UPDATE auth_sessions SET revoked_at=? WHERE token_hash=?", (time.time(), member.token_hash))
    return Response(status_code=204)


@router.get("/me", response_model=MemberResponse)
def me(request: Request, member: CurrentMember = Depends(current_member)):
    with db.reader(request.app.state.data_dir) as connection:
        return user_public(assert_current_member(connection, member))


@router.patch("/me", response_model=MemberResponse)
def update_profile(payload: ProfilePatch, request: Request, member: CurrentMember = Depends(current_member)):
    with db.transaction(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        connection.execute("UPDATE users SET nickname=?,updated_at=? WHERE id=?", (payload.nickname, db.now(), member.id))
        return user_public(connection.execute("SELECT * FROM users WHERE id=?", (member.id,)).fetchone())


def peer_profile(connection, user_id: str) -> dict:
    row = connection.execute("SELECT birth_year, sex FROM member_peer_profiles WHERE user_id=?", (user_id,)).fetchone()
    return {"birth_year": row["birth_year"], "sex": row["sex"]} if row else {"birth_year": None, "sex": None}


@router.get("/me/peer-profile", response_model=PeerProfileResponse)
def get_peer_profile(request: Request, member: CurrentMember = Depends(current_member)):
    with db.reader(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        return peer_profile(connection, member.id)


@router.put("/me/peer-profile", response_model=PeerProfileResponse)
def put_peer_profile(payload: PeerProfile, request: Request, member: CurrentMember = Depends(current_member)):
    with db.transaction(request.app.state.data_dir) as connection:
        assert_current_member(connection, member)
        connection.execute("""INSERT INTO member_peer_profiles (user_id, birth_year, sex, updated_at) VALUES (?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET birth_year=excluded.birth_year, sex=excluded.sex, updated_at=excluded.updated_at""",
            (member.id, payload.birth_year, payload.sex, db.now()))
        return peer_profile(connection, member.id)


@router.post("/change-password", status_code=204)
def change_password(payload: PasswordChange, request: Request, member: CurrentMember = Depends(current_member)):
    storage = request.app.state.data_dir
    with db.reader(storage) as connection:
        user = assert_current_member(connection, member)
    attempt = reserve_attempt(storage, request, "login", user["email"])
    if not PASSWORD_HASH.verify(payload.current_password.get_secret_value(), user["password_hash"]):
        # The current session is still valid; this is not an expired-token response.
        raise HTTPException(400, "현재 비밀번호가 올바르지 않아요.")
    hashed = PASSWORD_HASH.hash(payload.new_password.get_secret_value())
    with db.transaction(storage) as connection:
        current = assert_current_member(connection, member)
        if current["password_hash"] != user["password_hash"]:
            raise HTTPException(409, "비밀번호가 변경되었어요. 다시 로그인해 주세요.")
        connection.execute("UPDATE users SET password_hash=?,updated_at=? WHERE id=?", (hashed, db.now(), member.id))
        revoke_all(connection, member.id)
        connection.execute("DELETE FROM auth_attempts WHERE id=?", (attempt,))
    return Response(status_code=204)


@router.delete("/me", status_code=204)
def withdraw(payload: AccountWithdrawal, request: Request, member: CurrentMember = Depends(current_member)):
    """Remove login identity, retaining the agreed pseudonymous research records.

    Raw video, filenames and free text can still identify a person. Removing this
    account link does not anonymize those materials or rewrite historical backups.
    """
    storage = request.app.state.data_dir
    with db.reader(storage) as connection:
        user = assert_current_member(connection, member)
    attempt = reserve_attempt(storage, request, "login", user["email"])
    if not PASSWORD_HASH.verify(payload.current_password.get_secret_value(), user["password_hash"]):
        raise HTTPException(400, "현재 비밀번호가 올바르지 않아요.")
    with db.transaction(storage) as connection:
        current = assert_current_member(connection, member)
        if current["password_hash"] != user["password_hash"]:
            raise HTTPException(409, "비밀번호가 변경되었어요. 다시 로그인해 주세요.")
        # Keep the generated research participant ID, measurements and files, but
        # remove the only live mapping to email/nickname/account credentials.
        connection.execute("UPDATE sessions SET owner_user_id=NULL WHERE owner_user_id=?", (member.id,))
        connection.execute("UPDATE videos SET owner_user_id=NULL WHERE owner_user_id=?", (member.id,))
        connection.execute("DELETE FROM auth_sessions WHERE user_id=?", (member.id,))
        connection.execute("DELETE FROM member_peer_profiles WHERE user_id=?", (member.id,))
        connection.execute("DELETE FROM users WHERE id=?", (member.id,))
        connection.execute("DELETE FROM auth_attempts WHERE id=?", (attempt,))
    return Response(status_code=204)
