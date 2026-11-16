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

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from backend import db
from backend.auth import CurrentMember, assert_current_member, current_member, router as auth_router
from backend.capture_checks import CaptureCheckService, router as capture_checks_router
from backend.pain_events import router as pain_events_router, session_pain_onset, validate_pain_onset
from backend.notifications import NotificationService, router as notifications_router
from backend.schemas import (
    AnalysisCreate, AnalysisResponse, StoredCaptureSetup, HealthResponse, MovementCatalogResponse,
    SessionCreate, SessionListResponse, SessionPatch, SessionResponse, SYMPTOM_ADDITIVE_FIELDS, VideoResponse,
)
from backend.settings import DATA_DIR, MAX_BYTES, movement_catalog, resolve_protocol
from backend.video import VideoError, validate_and_prepare


def fingerprint(value) -> str:
    return hashlib.sha256(db.encode(value).encode()).hexdigest()


def request_value(payload) -> dict:
    """Preserve older retry hashes when a client omitted subsequently added fields."""
    value = payload.model_dump(mode="json", exclude={"request_id"})
    for field in ("reference_mode", "movement_id", "device_roll_deg", "device_roll_range_deg",
                  "camera_facing", "video_mirrored", "external_rotation_setup_confirmed"):
        if field not in payload.setup.model_fields_set:
            value["setup"].pop(field, None)
    if value["setup"].get("capture_protocol") is None:
        value["setup"].pop("capture_protocol", None)
    symptoms = getattr(payload, "symptoms", None)
    if symptoms is not None:
        for field in SYMPTOM_ADDITIVE_FIELDS:
            if field not in symptoms.model_fields_set:
                value["symptoms"].pop(field, None)
    return value


def required(connection, table, item_id, owner_user_id):
    if table not in {"videos", "analyses", "sessions"}:
        raise ValueError("Invalid table")
    if table == "analyses":
        row = connection.execute("""SELECT a.* FROM analyses a JOIN videos v ON v.id=a.video_id
            WHERE a.id=? AND v.owner_user_id=?""", (item_id, owner_user_id)).fetchone()
    else:
        row = connection.execute(f"SELECT * FROM {table} WHERE id=? AND owner_user_id=?",
                                 (item_id, owner_user_id)).fetchone()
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
    owner = row["owner_user_id"]
    value["video"] = video_public(required(connection, "videos", row["video_id"], owner)) if row["video_id"] else None
    value["analysis"] = analysis_public(required(connection, "analyses", row["analysis_id"], owner)) if row["analysis_id"] else None
    histories = connection.execute("""SELECT a.* FROM analyses a JOIN session_analyses sa
        ON a.id=sa.analysis_id JOIN videos v ON v.id=a.video_id
        WHERE sa.session_id=? AND v.owner_user_id=? ORDER BY sa.linked_at DESC""", (row["id"], owner)).fetchall()
    value["analysis_history"] = [analysis_public(item) for item in histories]
    value["comparison_key"] = comparison_key(value)
    if value["symptoms"].get("pain_onset") is not None:
        value["pain_onset_observation"] = session_pain_onset(connection, value)
    return value


def validate_link(connection, video_id, analysis_id, setup, owner_user_id, *, previous_setup=None):
    if video_id:
        required(connection, "videos", video_id, owner_user_id)
    if analysis_id:
        analysis = required(connection, "analyses", analysis_id, owner_user_id)
        if analysis["video_id"] != video_id:
            raise HTTPException(409, "분석 결과와 선택한 영상이 다릅니다.")
        if StoredCaptureSetup.model_validate(json.loads(analysis["setup"])).model_dump() != StoredCaptureSetup.model_validate(setup).model_dump():
            raise HTTPException(409, "분석의 촬영 조건과 기록의 조건이 다릅니다. 다시 분석하거나 분석 연결을 해제하세요.")
    elif setup.get("reference_mode", "none") != "none" and (
        previous_setup is None or StoredCaptureSetup.model_validate(setup).model_dump()
        != StoredCaptureSetup.model_validate(previous_setup).model_dump()
    ):
        # An old setup can only be retained on its existing record or linked to its
        # original analysis. It is never a way to create a new capture mode.
        raise HTTPException(422, "새 기록은 현재 촬영 방식으로 저장해 주세요.")


def filters(owner_user_id, date_from, date_to, movement_id):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "시작일은 종료일보다 늦을 수 없습니다.")
    clauses, values = ["owner_user_id=?"], [owner_user_id]
    for field, value in (("movement_id", movement_id),):
        if value is not None:
            clauses.append(f"{field}=?")
            values.append(value)
    for operator, value in ((">=", date_from), ("<=", date_to)):
        if value:
            clauses.append(f"substr(captured_at,1,10){operator}?")
            values.append(value.isoformat())
    return (" WHERE " + " AND ".join(clauses) if clauses else ""), values


def create_app(data_dir: Path | None = None, *, start_notifications: bool = True) -> FastAPI:
    storage = Path(data_dir or DATA_DIR).resolve()

    @asynccontextmanager
    async def lifespan(_app):
        db.initialize(storage)
        if start_notifications:
            _app.state.notification_service.start()
        try:
            yield
        finally:
            _app.state.notification_service.shutdown()
            _app.state.capture_check_service.shutdown()

    app = FastAPI(title="Team5 움직임 기록", lifespan=lifespan)
    app.state.data_dir = storage
    app.state.capture_check_service = CaptureCheckService()
    app.state.notification_service = NotificationService(storage)
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["Content-Type", "Authorization", "Range"], allow_credentials=False)
    app.include_router(auth_router)
    app.include_router(capture_checks_router)
    app.include_router(pain_events_router)
    app.include_router(notifications_router)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, error: RequestValidationError):
        # Pydantic's default response includes input, potentially the password.
        return JSONResponse(status_code=422, content={"detail": [
            {"loc": list(item["loc"]), "msg": item["msg"], "type": item["type"]}
            for item in error.errors()]})

    @app.middleware("http")
    async def private_response(request: Request, call_next):
        response = await call_next(request)
        if request.url.path.startswith(("/auth", "/videos", "/analyses", "/sessions", "/reports", "/capture-checks", "/notifications", "/notification-devices")):
            response.headers["Cache-Control"] = "private, no-store"
            response.headers["Pragma"] = "no-cache"
            existing_vary = response.headers.get("Vary")
            response.headers["Vary"] = f"{existing_vary}, Authorization" if existing_vary else "Authorization"
        return response

    @app.get("/health", response_model=HealthResponse)
    def health():
        return {"status": "ok"}

    @app.get("/movements", response_model=MovementCatalogResponse, response_model_exclude_unset=True)
    def movements():
        return movement_catalog()

    @app.post("/videos", status_code=201, response_model=VideoResponse, response_model_exclude_unset=True)
    async def upload_video(file: UploadFile = File(...),
                           request_id: str = Form(..., min_length=1, max_length=100, pattern=r"^[A-Za-z0-9_-]+$"),
                           original_filename: str | None = Form(default=None, max_length=255),
                           member: CurrentMember = Depends(current_member)):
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
                    previous = required(connection, "videos", previous["id"], member.id)
                    if previous["request_hash"] != digest:
                        raise HTTPException(409, "같은 요청 ID로 다른 영상을 제출할 수 없습니다.")
                    return video_public(previous)
            metadata = await run_in_threadpool(validate_and_prepare, incoming, output, filename)
            metadata["sha256"] = hasher.hexdigest()
            with db.transaction(storage) as connection:
                assert_current_member(connection, member)
                previous = connection.execute("SELECT * FROM videos WHERE request_id=?", (request_id,)).fetchone()
                if previous:
                    previous = required(connection, "videos", previous["id"], member.id)
                    if previous["request_hash"] != digest:
                        raise HTTPException(409, "같은 요청 ID로 다른 영상을 제출할 수 없습니다.")
                    return video_public(previous)
                connection.execute("""INSERT INTO videos
                    (id,request_id,request_hash,metadata,created_at,owner_user_id) VALUES (?,?,?,?,?,?)""",
                                   (video_id, request_id, digest, db.encode(metadata), db.now(), member.id))
                response = video_public(required(connection, "videos", video_id, member.id))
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

    def video_file(video_id, name, media_type, owner_user_id):
        with db.reader(storage) as connection:
            required(connection, "videos", video_id, owner_user_id)
        path = storage / "videos" / video_id / name
        if not path.is_file():
            raise HTTPException(404, "영상 파일이 없습니다. 원본 저장소를 확인하세요.")
        return FileResponse(path, media_type=media_type)

    @app.get("/videos/{video_id}/playback")
    def playback(video_id: str, member: CurrentMember = Depends(current_member)):
        return video_file(video_id, "playback.mp4", "video/mp4", member.id)

    @app.get("/videos/{video_id}/thumbnail")
    def thumbnail(video_id: str, member: CurrentMember = Depends(current_member)):
        return video_file(video_id, "thumbnail.jpg", "image/jpeg", member.id)

    @app.post("/analyses", status_code=202, response_model=AnalysisResponse, response_model_exclude_unset=True)
    def create_analysis(payload: AnalysisCreate, member: CurrentMember = Depends(current_member)):
        value = request_value(payload)
        digest = fingerprint(value)
        with db.transaction(storage) as connection:
            assert_current_member(connection, member)
            previous = connection.execute("SELECT * FROM analyses WHERE request_id=?", (payload.request_id,)).fetchone()
            if previous:
                previous = required(connection, "analyses", previous["id"], member.id)
                if previous["request_hash"] != digest:
                    raise HTTPException(409, "같은 요청 ID의 분석 조건이 변경되었습니다.")
                return analysis_public(previous)
            required(connection, "videos", payload.video_id, member.id)
            analysis_id, timestamp = str(uuid.uuid4()), db.now()
            connection.execute("""INSERT INTO analyses
                (id,request_id,request_hash,video_id,setup,status,created_at,updated_at)
                VALUES (?,?,?,?,?,'queued',?,?)""",
                (analysis_id, payload.request_id, digest, payload.video_id, db.encode(value["setup"]), timestamp, timestamp))
            return analysis_public(required(connection, "analyses", analysis_id, member.id))

    @app.get("/analyses/{analysis_id}", response_model=AnalysisResponse, response_model_exclude_unset=True)
    def get_analysis(analysis_id: str, member: CurrentMember = Depends(current_member)):
        with db.reader(storage) as connection:
            return analysis_public(required(connection, "analyses", analysis_id, member.id))

    @app.get("/analyses/{analysis_id}/frames.csv")
    def frames_csv(analysis_id: str, member: CurrentMember = Depends(current_member)):
        with db.reader(storage) as connection:
            analysis = required(connection, "analyses", analysis_id, member.id)
            if analysis["status"] != "completed":
                raise HTTPException(409, "분석 완료 후 다운로드할 수 있습니다.")
        path = storage / "analyses" / analysis_id / "frames.csv"
        if not path.is_file():
            raise HTTPException(404, "프레임 데이터를 찾을 수 없습니다.")
        return FileResponse(path, media_type="text/csv; charset=utf-8", filename=f"frames-{analysis_id}.csv")

    @app.post("/sessions", status_code=201, response_model=SessionResponse, response_model_exclude_unset=True)
    def create_session(payload: SessionCreate, member: CurrentMember = Depends(current_member)):
        value = request_value(payload)
        digest = fingerprint(value)
        with db.transaction(storage) as connection:
            assert_current_member(connection, member)
            previous = connection.execute("SELECT * FROM sessions WHERE request_id=?", (payload.request_id,)).fetchone()
            if previous:
                previous = required(connection, "sessions", previous["id"], member.id)
                if previous["request_hash"] != digest:
                    raise HTTPException(409, "저장 재시도의 내용이 변경되었습니다. 기존 요청을 먼저 확인하세요.")
                return session_public(connection, previous)
            if not payload.analysis_id:
                # Old offline symptom-only requests have no measured result to relabel.
                # Keep their original retry hash, but store the current capture mode.
                value["setup"]["reference_mode"] = "none"
            validate_link(connection, payload.video_id, payload.analysis_id, value["setup"], member.id)
            validate_pain_onset(connection, value["symptoms"], payload.video_id, member.id)
            protocol = resolve_protocol(payload.movement_id, payload.setup.capture_protocol)
            if payload.analysis_id:
                linked = required(connection, "analyses", payload.analysis_id, member.id)
                if linked["result"]:
                    protocol = json.loads(linked["result"]).get("versions", {}).get("protocol", protocol)
            session_id, timestamp = str(uuid.uuid4()), db.now()
            connection.execute("""INSERT INTO sessions
                (id,request_id,request_hash,participant_id,captured_at,movement_id,setup,symptoms,
                 video_id,analysis_id,protocol_version,created_at,updated_at,owner_user_id)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                               (session_id, payload.request_id, digest, member.participant_id,
                                value["captured_at"], payload.movement_id, db.encode(value["setup"]),
                                db.encode(value["symptoms"]), payload.video_id, payload.analysis_id,
                                protocol, timestamp, timestamp, member.id))
            if payload.analysis_id:
                connection.execute("INSERT INTO session_analyses VALUES (?,?,?)", (session_id, payload.analysis_id, timestamp))
            return session_public(connection, required(connection, "sessions", session_id, member.id))

    @app.patch("/sessions/{session_id}", response_model=SessionResponse, response_model_exclude_unset=True)
    def patch_session(session_id: str, payload: SessionPatch, member: CurrentMember = Depends(current_member)):
        updates = payload.model_dump(mode="json", exclude_unset=True)
        if any(key in updates and updates[key] is None for key in ("setup", "symptoms")):
            raise HTTPException(422, "촬영 조건과 증상 객체는 null로 바꿀 수 없습니다.")
        with db.transaction(storage) as connection:
            assert_current_member(connection, member)
            current = required(connection, "sessions", session_id, member.id)
            setup = updates.get("setup", json.loads(current["setup"]))
            analysis_id = updates.get("analysis_id", current["analysis_id"])
            validate_link(connection, current["video_id"], analysis_id, setup, member.id,
                          previous_setup=json.loads(current["setup"]))
            symptoms, timestamp = updates.get("symptoms", json.loads(current["symptoms"])), db.now()
            validate_pain_onset(connection, symptoms, current["video_id"], member.id)
            protocol = resolve_protocol(current["movement_id"], setup.get("capture_protocol"))
            if analysis_id:
                linked = required(connection, "analyses", analysis_id, member.id)
                if linked["result"]:
                    protocol = json.loads(linked["result"]).get("versions", {}).get("protocol", protocol)
            connection.execute("UPDATE sessions SET setup=?,symptoms=?,analysis_id=?,protocol_version=?,updated_at=? WHERE id=?",
                               (db.encode(setup), db.encode(symptoms), analysis_id, protocol, timestamp, session_id))
            if analysis_id:
                connection.execute("INSERT OR IGNORE INTO session_analyses VALUES (?,?,?)", (session_id, analysis_id, timestamp))
            return session_public(connection, required(connection, "sessions", session_id, member.id))

    @app.get("/sessions", response_model=SessionListResponse, response_model_exclude_unset=True)
    def list_sessions(date_from: date | None = None,
                      date_to: date | None = None, movement_id: str | None = None,
                      limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                      member: CurrentMember = Depends(current_member)):
        where, values = filters(member.id, date_from, date_to, movement_id)
        with db.reader(storage) as connection:
            total = connection.execute("SELECT count(*) FROM sessions" + where, values).fetchone()[0]
            rows = connection.execute("SELECT * FROM sessions" + where + " ORDER BY captured_at DESC,created_at DESC LIMIT ? OFFSET ?",
                                      [*values, limit, offset]).fetchall()
            return {"items": [session_public(connection, row) for row in rows], "total": total}

    @app.get("/sessions/{session_id}", response_model=SessionResponse, response_model_exclude_unset=True)
    def get_session(session_id: str, member: CurrentMember = Depends(current_member)):
        with db.reader(storage) as connection:
            return session_public(connection, required(connection, "sessions", session_id, member.id))

    @app.get("/reports")
    def report(date_from: date | None = None, date_to: date | None = None,
               format: str = Query("pdf", pattern="^(pdf|csv)$"), member: CurrentMember = Depends(current_member)):
        from backend.reports import export_csv, export_pdf
        where, values = filters(member.id, date_from, date_to, None)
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
