"""Migration fixtures use only temporary SQLite/files when the user runs pytest."""
import sqlite3

from backend import db


def create_pre_auth_database(directory):
    """Original compatible v2 schema, not a current initialize-and-undo fixture."""
    with sqlite3.connect(directory / "app.sqlite3") as connection:
        connection.executescript("""
            CREATE TABLE participants (id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
            CREATE TABLE videos (
                id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
                metadata TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE TABLE analyses (
                id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
                video_id TEXT NOT NULL REFERENCES videos(id), setup TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('queued','processing','completed','failed')),
                progress REAL NOT NULL DEFAULT 0, result TEXT, error TEXT,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE sessions (
                id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
                participant_id TEXT NOT NULL REFERENCES participants(id), captured_at TEXT NOT NULL,
                movement_id TEXT NOT NULL, setup TEXT NOT NULL, symptoms TEXT NOT NULL,
                video_id TEXT REFERENCES videos(id), analysis_id TEXT REFERENCES analyses(id),
                protocol_version TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE session_analyses (
                session_id TEXT NOT NULL REFERENCES sessions(id), analysis_id TEXT NOT NULL REFERENCES analyses(id),
                linked_at TEXT NOT NULL, PRIMARY KEY(session_id, analysis_id)
            );
        """)
        connection.execute("INSERT INTO participants VALUES ('P1','before')")
        connection.execute("INSERT INTO videos VALUES ('v1','upload-1','hash','{\"original_filename\":\"기존 영상.mp4\"}','before')")
        connection.execute("INSERT INTO analyses VALUES ('a1','analysis-1','hash','v1','{}','failed',0,NULL,'preserved failure','before','before')")
        connection.execute("INSERT INTO sessions VALUES ('s1','save-1','hash','P1','2026-10-31T10:00:00+09:00','shoulder_flexion','{}','{\"notes\":\"기존 기록\"}','v1','a1','upper-body-side-v2','before','before')")
        connection.execute("INSERT INTO session_analyses VALUES ('s1','a1','before')")
    video_folder = directory / "videos" / "v1"
    video_folder.mkdir(parents=True)
    (video_folder / "original.mp4").write_bytes(b"unchanged original")


def test_migration_backs_up_pre_auth_schema_and_preserves_unowned_records(tmp_path):
    create_pre_auth_database(tmp_path)
    db.initialize(tmp_path)
    backups = list((tmp_path / "backups").glob("before-member-auth-v1-*.sqlite3"))
    assert len(backups) == 1
    with sqlite3.connect(backups[0]) as backup:
        tables = {row[0] for row in backup.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "users" not in tables
        assert "owner_user_id" not in {row[1] for row in backup.execute("PRAGMA table_info(videos)")}
        assert backup.execute("SELECT symptoms FROM sessions WHERE id='s1'").fetchone()[0] == '{"notes":"기존 기록"}'
        assert backup.execute("SELECT error FROM analyses WHERE id='a1'").fetchone()[0] == "preserved failure"
    with db.reader(tmp_path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0
        assert connection.execute("SELECT owner_user_id FROM videos WHERE id='v1'").fetchone()[0] is None
        row = connection.execute("SELECT * FROM sessions WHERE id='s1'").fetchone()
        assert row["owner_user_id"] is None
        assert row["participant_id"] == "P1"
        assert row["protocol_version"] == "upper-body-side-v2"
        assert row["symptoms"] == '{"notes":"기존 기록"}'
        assert connection.execute("SELECT analysis_id FROM session_analyses WHERE session_id='s1'").fetchone()[0] == "a1"
        assert connection.execute("SELECT COUNT(*) FROM schema_migrations WHERE version=1").fetchone()[0] == 1
    assert (tmp_path / "videos" / "v1" / "original.mp4").read_bytes() == b"unchanged original"


def test_restarting_does_not_repeat_migration_or_reassign_existing_owners(tmp_path):
    create_pre_auth_database(tmp_path)
    db.initialize(tmp_path)
    with db.reader(tmp_path) as connection:
        before = tuple(connection.execute("SELECT * FROM sessions WHERE id='s1'").fetchone())
    backup_names = {p.name for p in (tmp_path / "backups").glob("*.sqlite3")}
    db.initialize(tmp_path)
    with db.reader(tmp_path) as connection:
        after = tuple(connection.execute("SELECT * FROM sessions WHERE id='s1'").fetchone())
        assert connection.execute("SELECT COUNT(*) FROM schema_migrations WHERE version=1").fetchone()[0] == 1
    assert before == after
    assert {p.name for p in (tmp_path / "backups").glob("*.sqlite3")} == backup_names
