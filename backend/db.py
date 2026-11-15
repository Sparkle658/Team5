"""SQLite metadata with short explicit transactions and additive schema setup."""
from __future__ import annotations

import json
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt


def lock_blocking(lock) -> None:
    """Wait for an exclusive lock (macOS/Linux: flock, Windows: msvcrt, retried until free)."""
    if fcntl is not None:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return
    lock.seek(0)
    while True:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)  # itself retries for ~10 s
            return
        except OSError:
            continue


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def encode(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False, separators=(",", ":"))


def connect(data_dir: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(data_dir / "app.sqlite3", timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    connection.execute("PRAGMA busy_timeout=30000")
    return connection


def initialize(data_dir: Path) -> None:
    data_dir.mkdir(parents=True, exist_ok=True)
    for name in ("videos", "analyses", "incoming"):
        (data_dir / name).mkdir(exist_ok=True)
    # API and worker may start together. Serialize schema changes, not normal jobs.
    with (data_dir / "migration.lock").open("a+") as lock:
        lock_blocking(lock)
        _initialize_locked(data_dir)


def _initialize_locked(data_dir: Path) -> None:
    with closing(connect(data_dir)) as connection:
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        migrated = "schema_migrations" in tables and connection.execute(
            "SELECT 1 FROM schema_migrations WHERE version=1").fetchone() is not None
        if tables and not migrated:
            # The online backup API includes committed WAL contents. Never copy
            # app.sqlite3 alone or invoke backup while holding our write transaction.
            backups = data_dir / "backups"
            backups.mkdir(exist_ok=True)
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
            destination = backups / f"before-member-auth-v1-{stamp}.sqlite3"
            with closing(sqlite3.connect(destination)) as backup:
                connection.backup(backup)
            destination.chmod(0o600)
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("BEGIN IMMEDIATE")
        try:
            _archive_empty_legacy(connection)
            schema = """
        CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS videos (
            id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
            metadata TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS analyses (
            id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
            video_id TEXT NOT NULL REFERENCES videos(id), setup TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('queued','processing','completed','failed')),
            progress REAL NOT NULL DEFAULT 0, result TEXT, error TEXT,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS analyses_queue ON analyses(status, created_at);
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
            participant_id TEXT NOT NULL REFERENCES participants(id), captured_at TEXT NOT NULL,
            movement_id TEXT NOT NULL, setup TEXT NOT NULL, symptoms TEXT NOT NULL,
            video_id TEXT REFERENCES videos(id), analysis_id TEXT REFERENCES analyses(id),
            protocol_version TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS sessions_participant_date ON sessions(participant_id, captured_at);
        CREATE TABLE IF NOT EXISTS session_analyses (
            session_id TEXT NOT NULL REFERENCES sessions(id), analysis_id TEXT NOT NULL REFERENCES analyses(id),
            linked_at TEXT NOT NULL, PRIMARY KEY(session_id, analysis_id)
        );
            """
            for statement in schema.split(";"):
                if statement.strip():
                    connection.execute(statement)
            _migrate_member_auth(connection)
            _migrate_notifications(connection)
            _migrate_peer_profiles(connection)
            connection.commit()
        except BaseException:
            connection.rollback()
            raise


def _migrate_member_auth(connection) -> None:
    connection.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)""")
    if connection.execute("SELECT 1 FROM schema_migrations WHERE version=1").fetchone():
        return
    connection.execute("""CREATE TABLE users (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        nickname TEXT NOT NULL, password_hash TEXT NOT NULL,
        participant_id TEXT NOT NULL UNIQUE REFERENCES participants(id),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL)""")
    connection.execute("""CREATE TABLE auth_sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
        created_at REAL NOT NULL, expires_at REAL NOT NULL, revoked_at REAL)""")
    connection.execute("CREATE INDEX auth_sessions_user ON auth_sessions(user_id)")
    connection.execute("""CREATE TABLE auth_attempts (
        id TEXT NOT NULL, kind TEXT NOT NULL, bucket TEXT NOT NULL, occurred_at REAL NOT NULL)""")
    connection.execute("CREATE INDEX auth_attempts_lookup ON auth_attempts(kind,bucket,occurred_at)")
    # Existing rows deliberately remain unowned. No participant-id guessing or
    # association with the first registered member is performed.
    connection.execute("ALTER TABLE videos ADD COLUMN owner_user_id TEXT REFERENCES users(id)")
    connection.execute("ALTER TABLE sessions ADD COLUMN owner_user_id TEXT REFERENCES users(id)")
    connection.execute("CREATE INDEX videos_owner ON videos(owner_user_id)")
    connection.execute("CREATE INDEX sessions_owner_date ON sessions(owner_user_id,captured_at)")
    connection.execute("INSERT INTO schema_migrations VALUES (1,?,?)", ("member-auth-and-ownership", now()))


def _migrate_notifications(connection) -> None:
    """Add durable completion events without re-notifying historical analyses."""
    statements = """
        CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY,
            owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
            analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
            status TEXT NOT NULL CHECK(status IN ('completed','failed')),
            created_at TEXT NOT NULL, read_at TEXT,
            UNIQUE(session_id,analysis_id,status)
        );
        CREATE INDEX IF NOT EXISTS notifications_owner ON notifications(owner_user_id,created_at);
        CREATE TABLE IF NOT EXISTS notification_devices (
            id TEXT PRIMARY KEY, installation_id TEXT NOT NULL UNIQUE,
            owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            auth_token_hash TEXT NOT NULL REFERENCES auth_sessions(token_hash) ON DELETE CASCADE,
            expo_push_token TEXT NOT NULL UNIQUE,
            platform TEXT NOT NULL CHECK(platform IN ('ios','android')),
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notification_deliveries (
            id TEXT PRIMARY KEY,
            notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
            device_id TEXT NOT NULL REFERENCES notification_devices(id) ON DELETE CASCADE,
            state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
            next_attempt_at REAL NOT NULL DEFAULT 0, lease_until REAL NOT NULL DEFAULT 0,
            lease_token TEXT, ticket_id TEXT, ticket_at REAL, error_code TEXT,
            UNIQUE(notification_id,device_id)
        );
        CREATE INDEX IF NOT EXISTS notification_delivery_queue ON notification_deliveries(state,next_attempt_at)
    """
    for statement in statements.split(';'):
        if statement.strip():
            connection.execute(statement)
    connection.execute("INSERT OR IGNORE INTO schema_migrations VALUES (2,?,?)",
                       ("analysis-completion-notifications", now()))


def _migrate_peer_profiles(connection) -> None:
    """Birth year and sex for the peer-norm comparison, kept with the login identity only.

    Deliberately separate from participants and sessions: withdrawal deletes this row
    together with the account, so it never joins the retained research records.
    """
    connection.execute("""CREATE TABLE IF NOT EXISTS member_peer_profiles (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        birth_year INTEGER NOT NULL, sex TEXT NOT NULL CHECK(sex IN ('male','female')),
        updated_at TEXT NOT NULL)""")
    connection.execute("INSERT OR IGNORE INTO schema_migrations VALUES (3,?,?)", ("member-peer-profiles", now()))


def _archive_empty_legacy(connection) -> None:
    """Preserve the empty prototype tables found in the existing workspace.

    Never guess a migration for populated legacy records or silently replace
    their payloads. Existing videos/CSVs remain untouched in every case.
    """
    tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    expected = {"videos": {"request_hash"}, "analyses": {"setup", "request_hash"},
                "sessions": {"captured_at", "symptoms", "request_hash"},
                "participants": {"created_at"}, "session_analyses": {"linked_at"}}
    incompatible = any(table in tables and not columns.issubset(
        {row[1] for row in connection.execute(f"PRAGMA table_info({table})")})
        for table, columns in expected.items())
    if not incompatible:
        return
    existing = [table for table in expected if table in tables]
    if any(connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0] for table in existing):
        raise RuntimeError("이전 형식의 SQLite 기록이 있어 자동 변경하지 않았습니다. 기존 DB를 보존하고 "
                           "TEAM5_DATA_DIR로 별도 저장소를 지정하거나 명시적인 데이터 이관을 진행하세요.")
    suffix = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S%f")
    for table in existing:
        connection.execute(f'ALTER TABLE "{table}" RENAME TO "legacy_{suffix}_{table}"')


@contextmanager
def transaction(data_dir: Path):
    connection = connect(data_dir)
    try:
        connection.execute("BEGIN IMMEDIATE")
        yield connection
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


@contextmanager
def reader(data_dir: Path):
    connection = connect(data_dir)
    try:
        yield connection
    finally:
        connection.close()
