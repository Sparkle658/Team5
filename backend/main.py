"""Local recording API. Analysis runs in ``python -m backend.worker``."""
from __future__ import annotations

import hashlib
import json
import logging
import shutil
import uuid
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from starlette.concurrency import run_in_threadpool

from backend import db
from backend.schemas import (
    AnalysisCreate, AnalysisResponse, CaptureSetup, HealthResponse, MovementCatalogResponse,
    SessionCreate, SessionListResponse, SessionPatch, SessionResponse, VideoResponse,
)
from backend.settings import DATA_DIR, MAX_BYTES, PROTOCOL_VERSION, movement_catalog
from backend.video import VideoError, validate_and_prepare


def fingerprint(value) -> str:
    return hashlib.sha256(db.encode(value).encode()).hexdigest()


def request_value(payload) -> dict:
    """Preserve pre-v2 retry hashes when the old client omitted reference_mode."""
    value = payload.model_dump(mode="json", exclude={"request_id"})
    if "reference_mode" not in payload.setup.model_fields_set:
        value["setup"].pop("reference_mode", None)
    return value


def required(connection, table, item_id):
    if table not in {"videos", "analyses", "sessions"}:
        raise ValueError("Invalid table")
    row = connection.execute(f"SELECT * FROM {table} WHERE id=?", (item_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "요청한 기록을 찾을 수 없습니다.")
    return row


def video_public(row):
    value = json.loads(row["metadata"])
    value.pop("original_file", None)
    return {**value, "id": row["id"], "playback_url": f"/videos/{row['id']}/playback",
            "thumbnail_url": f"/videos/{row['id']}/thumbnail"}


def analysis_public(row):
    return {"id": row["id"], "video_id": row["video_id"], "setup": json.loads(row["setup"]),
            "status": row["status"], "progress": row["progress"], "error": row["error"],
            "result": json.loads(row["result"]) if row["result"] else None,
            "created_at": row["created_at"], "updated_at": row["updated_at"]}


def session_public(connection, row):
    from backend.reports import comparison_key
    value = {key: row[key] for key in ("id", "participant_id", "captured_at", "movement_id", "video_id",
                                      "analysis_id", "protocol_version", "created_at", "updated_at")}
    value["setup"] = json.loads(row["setup"])
    value["symptoms"] = json.loads(row["symptoms"])
    value["video"] = video_public(required(connection, "videos", row["video_id"])) if row["video_id"] else None
    value["analysis"] = analysis_public(required(connection, "analyses", row["analysis_id"])) if row["analysis_id"] else None
    histories = connection.execute("""SELECT a.* FROM analyses a JOIN session_analyses sa
        ON a.id=sa.analysis_id WHERE sa.session_id=? ORDER BY sa.linked_at DESC""", (row["id"],)).fetchall()
    value["analysis_history"] = [analysis_public(item) for item in histories]
    value["comparison_key"] = comparison_key(value)
    return value


def validate_link(connection, video_id, analysis_id, setup):
    if video_id:
        required(connection, "videos", video_id)
    if analysis_id:
        analysis = required(connection, "analyses", analysis_id)
        if analysis["video_id"] != video_id:
            raise HTTPException(409, "분석 결과와 선택한 영상이 다릅니다.")
        if CaptureSetup.model_validate(json.loads(analysis["setup"])).model_dump() != CaptureSetup.model_validate(setup).model_dump():
            raise HTTPException(409, "분석의 촬영 조건과 기록의 조건이 다릅니다. 다시 분석하거나 분석 연결을 해제하세요.")


def filters(participant_id, date_from, date_to, movement_id):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "시작일은 종료일보다 늦을 수 없습니다.")
    clauses, values = [], []
    for field, value in (("participant_id", participant_id), ("movement_id", movement_id)):
        if value is not None:
            clauses.append(f"{field}=?")
            values.append(value)
    for operator, value in ((">=", date_from), ("<=", date_to)):
        if value:
            clauses.append(f"substr(captured_at,1,10){operator}?")
            values.append(value.isoformat())
    return (" WHERE " + " AND ".join(clauses) if clauses else ""), values


def create_app(data_dir: Path | None = None) -> FastAPI:
    storage = Path(data_dir or DATA_DIR).resolve()

    @asynccontextmanager
    async def lifespan(_app):
        db.initialize(storage)
        yield

    app = FastAPI(title="Team5 움직임 기록", lifespan=lifespan)
    app.state.data_dir = storage
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET", "POST", "PATCH"],
                       allow_headers=["Content-Type"], allow_credentials=False)

    @app.get("/health", response_model=HealthResponse)
    def health():
        return {"status": "ok"}

    @app.get("/movements", response_model=MovementCatalogResponse, response_model_exclude_unset=True)
    def movements():
        return movement_catalog()

    @app.post("/videos", status_code=201, response_model=VideoResponse, response_model_exclude_unset=True)
    async def upload_video(file: UploadFile = File(...),
                           request_id: str = Form(..., min_length=1, max_length=100, pattern=r"^[A-Za-z0-9_-]+$"),
                           original_filename: str | None = Form(default=None, max_length=255)):
        filename = Path((original_filename or file.filename or "video.mp4").replace("\\", "/")).name
        video_id = str(uuid.uuid4())
        incoming, output = storage / "incoming" / video_id, storage / "videos" / video_id
        hasher, size, committed = hashlib.sha256(), 0, False
        try:
            with incoming.open("wb") as handle:
                while chunk := await file.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise HTTPException(413, "영상 용량은 200MiB 이하여야 합니다.")
                    hasher.update(chunk)
                    handle.write(chunk)
            if not size:
                raise HTTPException(422, "빈 파일은 업로드할 수 없습니다.")
            digest = fingerprint({"sha256": hasher.hexdigest(), "filename": filename})
            with db.reader(storage) as connection:
                previous = connection.execute("SELECT * FROM videos WHERE request_id=?", (request_id,)).fetchone()
                if previous:
                    if previous["request_hash"] != digest:
                        raise HTTPException(409, "같은 요청 ID로 다른 영상을 제출할 수 없습니다.")
                    return video_public(previous)
            metadata = await run_in_threadpool(validate_and_prepare, incoming, output, filename)
            metadata["sha256"] = hasher.hexdigest()
            with db.transaction(storage) as connection:
                previous = connection.execute("SELECT * FROM videos WHERE request_id=?", (request_id,)).fetchone()
                if previous:
                    if previous["request_hash"] != digest:
                        raise HTTPException(409, "같은 요청 ID로 다른 영상을 제출할 수 없습니다.")
                    return video_public(previous)
                connection.execute("INSERT INTO videos VALUES (?,?,?,?,?)",
                                   (video_id, request_id, digest, db.encode(metadata), db.now()))
                response = video_public(required(connection, "videos", video_id))
            committed = True
            return response
        except VideoError as exc:
            raise HTTPException(422, str(exc)) from exc
        except OSError as exc:
            logging.exception("Video storage failed")
            raise HTTPException(503, "영상 저장에 실패했습니다. 서버 저장 공간과 권한을 확인하세요.") from exc
        finally:
            await file.close()
            incoming.unlink(missing_ok=True)
            if not committed and output.exists():
                shutil.rmtree(output)

    def video_file(video_id, name, media_type):
        with db.reader(storage) as connection:
            required(connection, "videos", video_id)
        path = storage / "videos" / video_id / name
        if not path.is_file():
            raise HTTPException(404, "영상 파일이 없습니다. 원본 저장소를 확인하세요.")
        return FileResponse(path, media_type=media_type)

    @app.get("/videos/{video_id}/playback")
    def playback(video_id: str):
        return video_file(video_id, "playback.mp4", "video/mp4")

    @app.get("/videos/{video_id}/thumbnail")
    def thumbnail(video_id: str):
        return video_file(video_id, "thumbnail.jpg", "image/jpeg")

    @app.post("/analyses", status_code=202, response_model=AnalysisResponse, response_model_exclude_unset=True)
    def create_analysis(payload: AnalysisCreate):
        value = request_value(payload)
        digest = fingerprint(value)
        with db.transaction(storage) as connection:
            previous = connection.execute("SELECT * FROM analyses WHERE request_id=?", (payload.request_id,)).fetchone()
            if previous:
                if previous["request_hash"] != digest:
                    raise HTTPException(409, "같은 요청 ID의 분석 조건이 변경되었습니다.")
                return analysis_public(previous)
            required(connection, "videos", payload.video_id)
            analysis_id, timestamp = str(uuid.uuid4()), db.now()
            connection.execute("""INSERT INTO analyses
                (id,request_id,request_hash,video_id,setup,status,created_at,updated_at)
                VALUES (?,?,?,?,?,'queued',?,?)""",
                (analysis_id, payload.request_id, digest, payload.video_id, db.encode(value["setup"]), timestamp, timestamp))
            return analysis_public(required(connection, "analyses", analysis_id))

    @app.get("/analyses/{analysis_id}", response_model=AnalysisResponse, response_model_exclude_unset=True)
    def get_analysis(analysis_id: str):
        with db.reader(storage) as connection:
            return analysis_public(required(connection, "analyses", analysis_id))

    @app.get("/analyses/{analysis_id}/frames.csv")
    def frames_csv(analysis_id: str):
        with db.reader(storage) as connection:
            analysis = required(connection, "analyses", analysis_id)
            if analysis["status"] != "completed":
                raise HTTPException(409, "분석 완료 후 다운로드할 수 있습니다.")
        path = storage / "analyses" / analysis_id / "frames.csv"
        if not path.is_file():
            raise HTTPException(404, "프레임 데이터를 찾을 수 없습니다.")
        return FileResponse(path, media_type="text/csv; charset=utf-8", filename=f"frames-{analysis_id}.csv")

    @app.post("/sessions", status_code=201, response_model=SessionResponse, response_model_exclude_unset=True)
    def create_session(payload: SessionCreate):
        value = request_value(payload)
        digest = fingerprint(value)
        with db.transaction(storage) as connection:
            previous = connection.execute("SELECT * FROM sessions WHERE request_id=?", (payload.request_id,)).fetchone()
            if previous:
                if previous["request_hash"] != digest:
                    raise HTTPException(409, "저장 재시도의 내용이 변경되었습니다. 기존 요청을 먼저 확인하세요.")
                return session_public(connection, previous)
            validate_link(connection, payload.video_id, payload.analysis_id, value["setup"])
            protocol = PROTOCOL_VERSION
            if payload.analysis_id:
                linked = required(connection, "analyses", payload.analysis_id)
                if linked["result"]:
                    protocol = json.loads(linked["result"]).get("versions", {}).get("protocol", protocol)
            session_id, timestamp = str(uuid.uuid4()), db.now()
            connection.execute("INSERT OR IGNORE INTO participants VALUES (?,?)", (payload.participant_id, timestamp))
            connection.execute("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                               (session_id, payload.request_id, digest, payload.participant_id,
                                value["captured_at"], payload.movement_id, db.encode(value["setup"]),
                                db.encode(value["symptoms"]), payload.video_id, payload.analysis_id,
                                protocol, timestamp, timestamp))
            if payload.analysis_id:
                connection.execute("INSERT INTO session_analyses VALUES (?,?,?)", (session_id, payload.analysis_id, timestamp))
            return session_public(connection, required(connection, "sessions", session_id))

    @app.patch("/sessions/{session_id}", response_model=SessionResponse, response_model_exclude_unset=True)
    def patch_session(session_id: str, payload: SessionPatch):
        updates = payload.model_dump(mode="json", exclude_unset=True)
        if any(key in updates and updates[key] is None for key in ("setup", "symptoms")):
            raise HTTPException(422, "촬영 조건과 증상 객체는 null로 바꿀 수 없습니다.")
        with db.transaction(storage) as connection:
            current = required(connection, "sessions", session_id)
            setup = updates.get("setup", json.loads(current["setup"]))
            analysis_id = updates.get("analysis_id", current["analysis_id"])
            validate_link(connection, current["video_id"], analysis_id, setup)
            symptoms, timestamp = updates.get("symptoms", json.loads(current["symptoms"])), db.now()
            connection.execute("UPDATE sessions SET setup=?,symptoms=?,analysis_id=?,updated_at=? WHERE id=?",
                               (db.encode(setup), db.encode(symptoms), analysis_id, timestamp, session_id))
            if analysis_id:
                connection.execute("INSERT OR IGNORE INTO session_analyses VALUES (?,?,?)", (session_id, analysis_id, timestamp))
            return session_public(connection, required(connection, "sessions", session_id))

    @app.get("/sessions", response_model=SessionListResponse, response_model_exclude_unset=True)
    def list_sessions(participant_id: str | None = None, date_from: date | None = None,
                      date_to: date | None = None, movement_id: str | None = None,
                      limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
        where, values = filters(participant_id, date_from, date_to, movement_id)
        with db.reader(storage) as connection:
            total = connection.execute("SELECT count(*) FROM sessions" + where, values).fetchone()[0]
            rows = connection.execute("SELECT * FROM sessions" + where + " ORDER BY captured_at DESC,created_at DESC LIMIT ? OFFSET ?",
                                      [*values, limit, offset]).fetchall()
            return {"items": [session_public(connection, row) for row in rows], "total": total}

    @app.get("/sessions/{session_id}", response_model=SessionResponse, response_model_exclude_unset=True)
    def get_session(session_id: str):
        with db.reader(storage) as connection:
            return session_public(connection, required(connection, "sessions", session_id))

    @app.get("/reports")
    def report(participant_id: str, date_from: date | None = None, date_to: date | None = None,
               format: str = Query("pdf", pattern="^(pdf|csv)$")):
        from backend.reports import export_csv, export_pdf
        where, values = filters(participant_id, date_from, date_to, None)
        with db.reader(storage) as connection:
            rows = connection.execute("SELECT * FROM sessions" + where + " ORDER BY captured_at", values).fetchall()
            sessions = [session_public(connection, row) for row in rows]
        if not sessions:
            raise HTTPException(404, "선택한 기간에 저장된 기록이 없습니다.")
        content = export_csv(sessions) if format == "csv" else export_pdf(sessions, storage)
        return Response(content, media_type="text/csv; charset=utf-8" if format == "csv" else "application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="team5-report.{format}"'})

    return app


app = create_app()
