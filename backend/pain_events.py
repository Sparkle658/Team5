"""Link a patient-reviewed video time to an observed, validated frame angle.

The chosen time is patient-reported. The derived angle is not proof of pain,
is never supplied by the client, and is never interpolated across missing frames.
"""
from __future__ import annotations

import csv
import json
import math
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from backend import db
from backend.auth import CurrentMember, current_member
from backend.schemas import PainOnsetObservation

router = APIRouter(tags=["pain onset"])
MAX_FRAME_OFFSET_SECONDS = 0.1
MAX_FRAME_FILE_BYTES = 32 * 1024 * 1024
MAX_FRAME_ROWS = 20000


def _finite(value) -> float | None:
    if isinstance(value, bool):
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def _unavailable(analysis_id: str | None, time_s: float, reason: str, **fields) -> dict:
    return {"analysis_id": analysis_id, "time_s": time_s, "frame_time_s": None,
            "angle_deg": None, "angle_reference": "camera_vertical", "status": "unavailable",
            "reason": reason, "sampling_delta_s": None, **fields}


def angle_at(data_dir: Path, analysis: dict | None, time_s: float) -> dict:
    """Find the nearest measured frame within 100ms, without filling missing data."""
    if not analysis:
        return _unavailable(None, time_s, "no_analysis")
    analysis_id = analysis["id"]
    if analysis.get("status") != "completed":
        return _unavailable(analysis_id, time_s, "analysis_failed" if analysis.get("status") == "failed" else "analysis_pending")
    directory = (Path(data_dir) / "analyses").resolve()
    path = (directory / analysis_id / "frames.csv").resolve()
    if not path.is_relative_to(directory):
        return _unavailable(analysis_id, time_s, "frame_data_unavailable")
    nearest = None
    distance = math.inf
    try:
        if path.stat().st_size > MAX_FRAME_FILE_BYTES:
            return _unavailable(analysis_id, time_s, "frame_data_too_large")
        with path.open(encoding="utf-8-sig", newline="") as handle:
            for index, row in enumerate(csv.DictReader(handle)):
                if index >= MAX_FRAME_ROWS:
                    return _unavailable(analysis_id, time_s, "frame_data_too_large")
                timestamp = _finite(row.get("time_s"))
                if timestamp is None or not 0 <= timestamp <= 60:
                    continue
                delta = abs(timestamp - time_s)
                if delta < distance:
                    nearest, distance = row, delta
    except (OSError, UnicodeError, csv.Error):
        return _unavailable(analysis_id, time_s, "frame_data_unavailable")
    if nearest is None:
        return _unavailable(analysis_id, time_s, "frame_data_unavailable")
    frame_time = float(nearest["time_s"])
    sampling = {"frame_time_s": frame_time, "sampling_delta_s": distance}
    if distance > MAX_FRAME_OFFSET_SECONDS + 1e-9:
        return _unavailable(analysis_id, time_s, "no_nearby_frame", **sampling)
    angle = _finite(nearest.get("arm_elevation_deg_raw"))
    reasons = (nearest.get("arm_elevation_deg_reasons") or "").strip()
    if angle is None or not 0 <= angle <= 180 or reasons:
        return _unavailable(analysis_id, time_s, "landmark_unreliable_or_missing", **sampling)
    return {**_unavailable(analysis_id, time_s, "", **sampling),
            "status": "available", "angle_deg": angle, "reason": None}


def validate_pain_onset(connection, symptoms: dict, video_id: str | None, owner_user_id: str) -> None:
    """Call in the same transaction as create/PATCH; old omitted events are a no-op."""
    event = symptoms.get("pain_onset")
    if event is None:
        return
    if not video_id or event["video_id"] != video_id:
        raise HTTPException(422, "통증 시작 시점은 현재 기록의 영상에 연결해야 합니다.")
    video = connection.execute("SELECT metadata FROM videos WHERE id=? AND owner_user_id=?",
                               (video_id, owner_user_id)).fetchone()
    if video is None:
        raise HTTPException(404, "요청한 영상을 찾을 수 없습니다.")
    duration = _finite(json.loads(video["metadata"]).get("duration_seconds"))
    time_s = _finite(event.get("time_s"))
    if duration is None or time_s is None or not 0 <= time_s <= duration + 1e-6:
        raise HTTPException(422, "통증 시작 시점은 영상 길이 안에서 선택해야 합니다.")


def session_pain_onset(connection, session: dict) -> dict | None:
    """Derive display evidence without changing the stored/frozen save request."""
    event = session.get("symptoms", {}).get("pain_onset")
    if event is None:
        return None
    analysis = session.get("analysis")
    if event["video_id"] != session.get("video_id"):
        return _unavailable(analysis.get("id") if analysis else None, event["time_s"], "video_mismatch")
    if not (session.get("video") or {}).get("pain_timeline_verified", False):
        return _unavailable(analysis.get("id") if analysis else None, event["time_s"], "video_timeline_unverified")
    filename = next((row[2] for row in connection.execute("PRAGMA database_list") if row[1] == "main"), "")
    if not filename:
        return _unavailable(analysis.get("id") if analysis else None, event["time_s"], "frame_data_unavailable")
    return angle_at(Path(filename).parent, analysis, event["time_s"])


@router.get("/analyses/{analysis_id}/angle-at", response_model=PainOnsetObservation)
def analysis_angle_at(request: Request, analysis_id: str,
                      time_s: float = Query(ge=0, le=60, allow_inf_nan=False),
                      member: CurrentMember = Depends(current_member)):
    # A sync route runs in the API thread pool; CSV I/O never blocks its event loop.
    with db.reader(request.app.state.data_dir) as connection:
        analysis = connection.execute("""SELECT a.id,a.status,v.metadata FROM analyses a JOIN videos v ON a.video_id=v.id
            WHERE a.id=? AND v.owner_user_id=?""", (analysis_id, member.id)).fetchone()
        if analysis is None:
            raise HTTPException(404, "요청한 분석을 찾을 수 없습니다.")
        metadata = json.loads(analysis["metadata"])
        duration = _finite(metadata.get("duration_seconds"))
        if duration is None or time_s > duration + 1e-6:
            raise HTTPException(422, "선택한 시점이 영상 길이를 벗어났습니다.")
        value = {"id": analysis["id"], "status": analysis["status"]}
        if not metadata.get("pain_timeline_verified", False):
            return _unavailable(analysis_id, time_s, "video_timeline_unverified")
    return angle_at(request.app.state.data_dir, value, time_s)
