"""Exports of stored observations; this module never recomputes pose metrics.

CSV keeps full stored numerical precision. PDF uses the same one-decimal display
precision as the app. Comparison groups describe acquisition compatibility, not
clinical comparability or evidence of a treatment effect.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

from backend.schemas import SYMPTOM_TIMING_FIELDS
from analysis.protocols import COMFORT_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL
from analysis.metrics import COMFORT_METRIC_VERSION, RAISED_METRIC_VERSION


METRICS = {
    "arm_trunk_angle_deg": "팔–몸통 각도",
    "trunk_tilt_deg": "몸통 기울기",
    "head_trunk_angle_deg": "머리–몸통 상대 기울기",
    "arm_elevation_deg": "팔 거상각 · 화면 수직 기준",
    "elbow_angle_deg": "팔꿈치 각도",
    "shoulder_rise_ratio": "이전 기준 길이 대비 어깨 상승",
    "external_rotation_deg": "능동 외회전 추정각 · 완료 반복 최대각의 평균",
}
QUALITY_LABELS = {
    "available": "분석 가능",
    "caution": "주의",
    "unavailable": "측정 불가",
}
STATUS_LABELS = {
    "queued": "분석 대기",
    "processing": "분석 중",
    "completed": "분석 완료",
    "failed": "분석 실패",
}
PAIN_PHASE_LABELS = {
    "raising": "팔을 올릴 때", "top": "가장 높이 들었을 때", "lowering": "팔을 내릴 때",
    "after_movement": "동작을 마친 뒤", "none": "통증 없음",
}
EXTERNAL_ROTATION_PAIN_PHASE_LABELS = {
    **PAIN_PHASE_LABELS, "raising": "바깥으로 돌릴 때", "top": "가장 바깥 지점에서", "lowering": "시작 위치로 돌아올 때",
}
PAIN_DURATION_LABELS = {
    "none": "동작 후 통증 없음", "under_1_min": "1분 미만", "1_to_10_min": "1–10분",
    "10_to_30_min": "10–30분", "over_30_min": "30분 초과", "ongoing": "입력 시점에도 지속 중",
    "unknown": "잘 모르겠음",
}
COMPLETION_LABELS = {"completed": "완료", "stopped": "중단"}
STOP_REASON_LABELS = {
    "pain": "통증", "tingling": "저림", "weakness": "힘 빠짐", "fatigue": "피로",
    "technical": "촬영·기기 문제", "other": "기타",
}
PAIN_SOURCE_LABELS = {
    "before_recording": "촬영 전에 입력", "after_recording": "촬영 후 현재 상태 입력", "recalled": "당시 상태를 회상해 입력",
}
QUALITY_REASON_LABELS = {
    "tracking_lost": "분석 대상 추적 소실",
    "multiple_people": "여러 사람이 보여 분석 대상이 불명확함",
    "person_missing": "사람이 검출되지 않은 구간 있음",
    "invalid_person_box": "사람 영역을 안정적으로 검출하지 못함",
    "degenerate_body_axis": "몸통 기준축을 안정적으로 계산할 수 없음",
    "timestamp_gap_at_least_0.5_seconds": "영상 시각 간격이 0.5초 이상 끊김",
    "degenerate_joint_vector": "관절 위치가 겹쳐 각도를 계산할 수 없음",
    "baseline_missing_or_not_still": "처음 3초의 기준 자세가 부족하거나 움직임이 큼",
    "raised_baseline_missing_or_not_still": "처음 3초의 팔을 올린 기준 자세가 부족하거나 움직임이 큼",
    "lowered_position_not_reached": "팔을 내린 위치에 도달하지 않아 반복에서 제외함",
    "missing_near_peak": "팔 최대 거상 부근에 검출 누락 있음",
    "missing_at_peak": "팔 최대 거상 시점의 관절이 보이지 않음",
    "insufficient_valid_duration": "유효 분석 구간이 70% 미만임",
    "limited_valid_duration": "유효 분석 구간이 90% 미만임",
    "no_valid_repetitions": "유효하게 완료된 반복이 없음",
    "repetition_range_not_reached": "반복 판정 범위에 도달하지 않음",
    "incomplete_repetition": "팔을 내리는 동작이 완료되지 않음",
    "tracking_gap_at_least_0.5_seconds": "반복 중 0.5초 이상 검출 누락",
    "movement_shorter_than_0.5_seconds": "반복 수행 시간이 0.5초 미만",
    "fewer_than_three_repetitions": "유효 반복이 3회 미만임",
    "tracking_gap_at_least_0.5_seconds": "반복 중 관절 검출이 0.5초 이상 끊김",
    "movement_shorter_than_0.5_seconds": "동작이 0.5초보다 짧음",
    "incomplete_repetition": "해당 프로토콜의 한 반복을 마치기 전에 영상이 종료됨",
    "not_applicable_to_external_rotation": "외회전 동작에 적용하지 않는 지표",
    "external_rotation_geometry_too_small": "아래팔 또는 위팔의 영상 길이가 너무 짧아 계산 불가",
    "external_rotation_projection_out_of_domain": "아래팔 투영 길이비가 계산 가능한 범위를 벗어남",
    "external_rotation_forearm_not_horizontal": "추정한 아래팔 위치에서 수평 조건을 확인하지 못함",
    "external_rotation_reference_arm_not_hanging": "추정한 반대 팔 위치에서 아래로 내린 기준 자세를 확인하지 못함",
    "external_rotation_upperarm_not_at_side": "추정한 위팔 위치에서 몸통 옆의 기준 자세를 확인하지 못함",
    "external_rotation_shoulders_or_camera_tilted": "추정한 어깨선이 수평 조건을 벗어남",
    "external_rotation_front_view_not_established": "정면 배치를 확인할 영상 기하 조건이 부족함",
    "external_rotation_tracking_gap": "외회전 반복 중 영상·관절 추적이 끊김",
    "external_rotation_invalid_frame_in_attempt": "외회전 반복 중 측정 불가 프레임이 있어 반복에서 제외함",
    "external_rotation_return_not_observed": "시작 위치로 복귀하기 전에 동작 또는 영상이 끝남",
    "external_rotation_no_completed_repetitions": "완료된 유효 외회전 반복이 없음",
    "external_rotation_fewer_than_three_repetitions": "완료된 유효 외회전 반복이 3회 미만임",
    "external_rotation_motion_too_brief": "움직임이 너무 짧아 완료 반복에서 제외함",
    "external_rotation_bridged_geometry_gap": "최대각 이외 구간의 순간적인 기하 판정 탈락을 건너뛴 관찰 반복",
    "external_rotation_unrepresentative_repetitions": "큰 동작이 제외되어 남은 동작 평균을 대표값으로 사용하지 않음",
    "external_rotation_incomplete_larger_attempt": "더 큰 미완료 동작이 있어 완료 반복 평균의 문헌 비교를 보류함",
    "external_rotation_peak_not_measurable": "동작은 확인했으나 최대각을 계산하지 못한 구간이 있음",
    "external_rotation_angle_samples_missing": "동작 중 일부 구간의 각도를 계산하지 못함",
    "external_rotation_minor_movement": "주요 반복보다 작은 움직임으로 별도 기록함",
    "external_rotation_upperarm_not_down": "추정 팔꿈치가 어깨보다 아래에 있지 않음",
}
SETUP_LABELS = {
    "side": "측정 팔",
    "facing_direction": "화면상 바라보는 방향",
    "reference_mode": "이전 측정 기준",
    "lens_height_cm": "렌즈 높이(cm)",
    "distance_cm": "촬영 거리(cm)",
    # In-app recordings derive these two from the motion sensor; older records were manual checks.
    "tripod_used": "촬영 중 고정",
    "side_view_confirmed": "측면 배치 확인",
    "level_confirmed": "수평 확인",
    "lighting": "조명",
    "clothing": "복장",
}
# Measured per recording, so they are reported but never split comparison groups.
DEVICE_LABELS = {
    "device_roll_deg": "휴대폰 기울기(°)",
    "device_roll_range_deg": "촬영 중 흔들림(°)",
}
EXTERNAL_ROTATION_SETUP_LABELS = {
    "camera_facing": "카메라 방향",
    "video_mirrored": "저장 영상 좌우 반전",
    "external_rotation_setup_confirmed": "외회전 시작 자세 확인 (사용자 보고)",
}
COMPARISON_SETUP_FIELDS = (
    *SETUP_LABELS,
    "condition",
    "camera_facing",
    "camera_model",
    "lens",
    "protocol_version",
)


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def _result(session: dict[str, Any]) -> dict[str, Any]:
    return _dict(_dict(session.get("analysis")).get("result"))


def _is_external_rotation(session: dict[str, Any]) -> bool:
    result = _result(session)
    return (session.get("movement_id") == "shoulder_external_rotation"
            or result.get("movement_id") == "shoulder_external_rotation"
            or _dict(result.get("versions")).get("metric") in {"external-rotation-2d-v1", "external-rotation-2d-v2", "external-rotation-2d-v3", "external-rotation-2d-v4"})


def _display_metrics(session: dict[str, Any]) -> tuple[str, ...]:
    if _is_external_rotation(session):
        return ("external_rotation_deg",)
    result = _result(session)
    version = _dict(result.get("versions")).get("metric")
    reference = result.get("reference_mode", _dict(session.get("setup")).get("reference_mode", "none"))
    if not result or (version in ("upper-body-2d-v2", RAISED_METRIC_VERSION, COMFORT_METRIC_VERSION) and reference == "none"):
        return ("arm_elevation_deg", "elbow_angle_deg")
    # Archived results retain the metrics actually stored with their original meaning.
    return tuple(name for name in METRICS if name != "external_rotation_deg" and name in _dict(result.get("metrics")))


def _baseline_description(session: dict[str, Any]) -> str:
    if _is_external_rotation(session):
        return "시작 자세: 서서 위팔을 몸통 옆에 붙이고 팔꿈치를 굽힌 상태. 시작값은 관찰값이며 임의로 0°로 보정하지 않습니다. 한 반복은 바깥으로 돌리기 → 시작 위치로 복귀입니다."
    protocol = _dict(_result(session).get("versions")).get("protocol") or session.get("protocol_version") or _dict(session.get("setup")).get("capture_protocol")
    if protocol == COMFORT_FLEXION_PROTOCOL:
        return "기준 자세: 녹화 시작의 편안한 자세. 정지 구간이 부족하거나 반복을 끝내지 못해도 관찰된 움직임을 보존합니다. 각도 목표·통과 기준 없이 편안하게 수행한 범위를 기록하며 실제 최대 가동범위를 확정하지 않습니다."
    if protocol == RAISED_FLEXION_PROTOCOL:
        return "기준 자세: 녹화 첫 3초 동안 팔을 올린 자세. 시작 대비 값은 이 자세와의 차이이며 팔을 내린 중립 자세 대비 변화가 아닙니다. 반복 1회는 올린 상태 → 내림 → 다시 올림입니다."
    return "기준 자세: 녹화 첫 3초 동안 팔을 내린 자세. 반복 1회는 내린 상태 → 올림 → 다시 내림입니다."


def _pain_onset_description(session: dict[str, Any]) -> str:
    event = _dict(_dict(session.get("symptoms")).get("pain_onset"))
    if not event:
        return "통증 시작 시점: 미입력"
    evidence = _dict(session.get("pain_onset_observation"))
    angle = _number(evidence.get("angle_deg")) if evidence.get("status") == "available" else None
    reference = "외회전 2D 추정" if evidence.get("angle_reference") == "external_rotation_2d" else "화면 수직 기준"
    measurement = f"추정 팔 각도 {_decimal(angle)} ({reference})" if angle is not None else "해당 시점의 각도 측정 불가"
    frame = _number(evidence.get("frame_time_s"))
    frame_text = f" · 대응 영상 프레임 {_decimal(frame, '초')}" if angle is not None and frame is not None else ""
    return (f"통증 시작 시점: 영상 {_decimal(event.get('time_s'), '초')} · {measurement}{frame_text}. "
            "환자가 영상을 다시 보며 회상해 선택한 시점이며, 영상만으로 통증을 판정한 결과가 아닙니다.")


def _metric(session: dict[str, Any], name: str) -> dict[str, Any]:
    return _dict(_dict(_result(session).get("metrics")).get(name))


def _metric_value(session: dict[str, Any], name: str) -> float | None:
    metric = _metric(session, name)
    if _dict(metric.get("quality")).get("status") == "unavailable":
        return None
    return _number(metric.get("value"))


def comparison_key(session: dict[str, Any]) -> str:
    """Stable key for participant, task, acquisition conditions and versions.

    Record IDs, pain scores, free-form notes and treatment history do not change
    the key. Missing conditions are retained as missing; they are not presumed to
    be known/equivalent to a confirmed condition. Heights 140 and 140.0 agree.
    """
    setup = _dict(session.get("setup"))
    conditions = {name: setup.get(name) for name in COMPARISON_SETUP_FIELDS}
    conditions["reference_mode"] = setup.get("reference_mode", "none")
    if _is_external_rotation(session):
        conditions.update({name: setup.get(name) for name in EXTERNAL_ROTATION_SETUP_LABELS})
    for name in ("lens_height_cm", "distance_cm"):
        conditions[name] = _number(conditions[name])
    payload = {
        "participant_id": session.get("participant_id"),
        "movement_id": session.get("movement_id"),
        "protocol_version": (
            _dict(_result(session).get("versions")).get("protocol")
            or session.get("protocol_version") or setup.get("capture_protocol") or setup.get("protocol_version")
        ),
        "setup": conditions,
        "versions": _dict(_result(session).get("versions")),
    }
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _csv_cell(value: Any) -> Any:
    """Keep missing values empty, and neutralize spreadsheet text formulas."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return value if math.isfinite(value) else ""
    if isinstance(value, (list, dict)):
        value = json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)
    text = str(value)
    stripped = text.lstrip(" \t\r\n\v\f\ufeff")
    if stripped.startswith(("=", "+", "-", "@")) or text.startswith(("\t", "\r", "\n")):
        return "'" + text
    return text


def _timestamp(session: dict[str, Any]) -> float:
    try:
        value = datetime.fromisoformat(str(session.get("captured_at", "")).replace("Z", "+00:00"))
        if value.tzinfo is None:
            value = value.replace(tzinfo=ZoneInfo("Asia/Seoul"))
        return value.timestamp()
    except (TypeError, ValueError, OverflowError):
        return 0.0


def _sorted_sessions(sessions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(sessions, key=lambda item: (_timestamp(item), str(item.get("id", ""))))


def export_csv(sessions: list[dict[str, Any]]) -> bytes:
    """One row per stored session, including missing/failed analyses."""
    columns = [
        "session_id", "participant_id", "captured_at", "movement_id",
        "video_id", "original_filename", "analysis_id", "analysis_status", "analysis_error",
        "comparison_key", *SETUP_LABELS, *DEVICE_LABELS, *EXTERNAL_ROTATION_SETUP_LABELS, "capture_notes", "pain_before", "pain_during", *SYMPTOM_TIMING_FIELDS,
        "shoulder_pain_before", "shoulder_pain", "pain_regions", "other_pain_location", "other_pain_score", "group_pain", "neck_pain", "arm_tingling", "arm_tingling_score", "situations",
        "treatments", "exercise", "notes", "versions", "processing_seconds",
        "repetition_reference", "dynamics", "capture_protocol", "protocol_version", "baseline_reference",
        "pain_onset_observation", "pain_onset_time_s", "pain_onset_angle_deg", "pain_onset_frame_time_s", "pain_onset_angle_status", "pain_onset_angle_reference",
        "observed_motion", "movement_attempts", "observed_max_angle_deg", "observed_max_time_s", "observed_completed_count", "observed_partial_count",
        "repetitions", "research_reference",
    ]
    metric_fields = (
        "value", "baseline", "change", "unit", "reference", "status", "valid_duration_ratio",
        "valid_rep_count", "longest_missing_seconds", "baseline_valid",
        "validation_status", "reasons",
    )
    columns.extend(f"{metric}_{field}" for metric in METRICS for field in metric_fields)
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=columns, lineterminator="\r\n")
    writer.writeheader()
    for session in _sorted_sessions(sessions):
        setup = _dict(session.get("setup"))
        symptoms = _dict(session.get("symptoms"))
        analysis = _dict(session.get("analysis"))
        result = _result(session)
        onset = _dict(symptoms.get("pain_onset"))
        evidence = _dict(session.get("pain_onset_observation"))
        observed = _dict(result.get("observed_motion"))
        row = {
            "session_id": session.get("id"),
            "participant_id": session.get("participant_id"),
            "captured_at": session.get("captured_at"),
            "movement_id": session.get("movement_id"),
            "video_id": session.get("video_id"),
            "original_filename": _dict(session.get("video")).get("original_filename"),
            "analysis_id": session.get("analysis_id"),
            "analysis_status": analysis.get("status"),
            "analysis_error": analysis.get("error"),
            "comparison_key": comparison_key(session),
            **{name: setup.get(name) for name in (*SETUP_LABELS, *DEVICE_LABELS, *EXTERNAL_ROTATION_SETUP_LABELS)},
            "capture_notes": setup.get("notes"),
            **{name: symptoms.get(name) for name in (
                "pain_before", "pain_during", *SYMPTOM_TIMING_FIELDS, "shoulder_pain_before", "shoulder_pain", "pain_regions", "other_pain_location", "other_pain_score", "group_pain", "neck_pain",
                "arm_tingling", "arm_tingling_score", "situations", "treatments", "exercise", "notes",
            )},
            "versions": result.get("versions"),
            "processing_seconds": result.get("processing_seconds"),
            "repetition_reference": result.get("repetition_reference"),
            "dynamics": result.get("dynamics"),
            "capture_protocol": setup.get("capture_protocol"),
            "protocol_version": _dict(result.get("versions")).get("protocol") or session.get("protocol_version"),
            "baseline_reference": result.get("baseline_reference"),
            "pain_onset_observation": session.get("pain_onset_observation"),
            "pain_onset_time_s": onset.get("time_s"),
            "pain_onset_angle_deg": evidence.get("angle_deg") if evidence.get("status") == "available" else None,
            "pain_onset_frame_time_s": evidence.get("frame_time_s"),
            "pain_onset_angle_status": evidence.get("status"),
            "pain_onset_angle_reference": evidence.get("angle_reference"),
            "observed_motion": result.get("observed_motion"),
            "movement_attempts": result.get("attempts"),
            "observed_max_angle_deg": observed.get("max_angle_deg"),
            "observed_max_time_s": observed.get("max_time_s"),
            "observed_completed_count": observed.get("completed_count"),
            "observed_partial_count": observed.get("partial_count"),
            "repetitions": result.get("repetitions"),
            "research_reference": result.get("research_reference"),
        }
        for name in METRICS:
            metric = _metric(session, name)
            quality = _dict(metric.get("quality"))
            for field in metric_fields:
                value = metric.get(field) if field in ("value", "baseline", "change", "unit", "reference") else quality.get(field)
                if field == "value":
                    value = _metric_value(session, name)
                row[f"{name}_{field}"] = value
        writer.writerow({key: _csv_cell(value) for key, value in row.items()})
    return output.getvalue().encode("utf-8-sig")


def _pdf_font() -> str:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.pdfbase.ttfonts import TTFont

    font_name = "Team5Korean"
    if font_name in pdfmetrics.getRegisteredFontNames():
        return font_name
    candidates = [
        os.environ.get("TEAM5_PDF_FONT", ""),
        "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
        "/System/Library/Fonts/AppleGothic.ttf",
        "/usr/share/fonts/truetype/nanum/NanumGothic.ttf",
        "C:/Windows/Fonts/malgun.ttf",
        "/System/Library/Fonts/AppleSDGothicNeo.ttc",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            try:
                pdfmetrics.registerFont(TTFont(font_name, candidate, subfontIndex=0))
                return font_name
            except Exception:
                # Some TTC files use outlines unsupported by ReportLab. Try the
                # next local font without silently dropping Korean characters.
                continue
    fallback = "HYGothic-Medium"
    if fallback not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(UnicodeCIDFont(fallback))
    return fallback


def _text(value: Any) -> str:
    if value is None or value == "":
        return "미입력"
    if isinstance(value, bool):
        return "예" if value else "아니오"
    if isinstance(value, list):
        return ", ".join(_text(item) for item in value) if value else "없음"
    if isinstance(value, dict):
        return ", ".join(f"{key}: {_text(item)}" for key, item in value.items()) if value else "없음"
    return str(value)


def _decimal(value: Any, suffix: str = "°") -> str:
    number = _number(value)
    digits = 3 if suffix == "배" else 2 if suffix == "초" else 1
    return "—" if number is None else f"{number:.{digits}f}{suffix}"


def _pain_input_description(symptoms: dict, phase: str) -> str:
    source = PAIN_SOURCE_LABELS.get(symptoms.get(f"pain_{phase}_source"), "입력 방식 미기록")
    timestamp = symptoms.get(f"pain_{phase}_recorded_at")
    label = _date({"captured_at": timestamp}) if timestamp else "미기록"
    return f"{source} · 입력 날짜 {label}"


def _unit(name: str) -> str:
    return "배" if name == "shoulder_rise_ratio" else "°"


def _metric_label(session: dict, name: str) -> str:
    if name == "external_rotation_deg" and _dict(_result(session).get("versions")).get("metric") == "external-rotation-2d-v4":
        return "능동 외회전 추정각 · 완료 반복 관측 최대각의 평균"
    if _dict(_result(session).get("versions")).get("metric") in ("upper-body-2d-v2", RAISED_METRIC_VERSION, COMFORT_METRIC_VERSION):
        labels = {"arm_trunk_angle_deg": "팔–이전 표면 기준축 각도", "trunk_tilt_deg": "이전 표면 기준축 기울기",
                  "head_trunk_angle_deg": "머리–이전 표면 기준축 상대 기울기"}
        return labels.get(name, METRICS[name])
    return METRICS[name]


def _date(session: dict[str, Any], short: bool = False) -> str:
    timestamp = _timestamp(session)
    if timestamp == 0:
        return _text(session.get("captured_at"))
    value = datetime.fromtimestamp(timestamp, ZoneInfo("Asia/Seoul"))
    return value.strftime("%m/%d" if short else "%Y-%m-%d")


def _paragraph(value: Any, style: Any) -> Any:
    from reportlab.platypus import Paragraph

    return Paragraph(escape(_text(value)).replace("\n", "<br/>"), style)


def _artifact_path(data_dir: Path, folder: str, artifact_id: Any, filename: str) -> Path | None:
    if not isinstance(artifact_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", artifact_id):
        return None
    root = (data_dir / folder).resolve()
    path = (root / artifact_id / filename).resolve()
    return path if path.is_relative_to(root) and path.is_file() else None


def _representative_image(data_dir: Path, session: dict[str, Any]) -> tuple[Path | None, str]:
    analysis = _dict(session.get("analysis"))
    analysis_id = session.get("analysis_id") or analysis.get("id")
    if analysis.get("status") == "completed":
        path = _artifact_path(data_dir, "analyses", analysis_id, "representative.jpg")
        if path is not None:
            peak_frame = _result(session).get("representative_peak_frame")
            if _is_external_rotation(session):
                if peak_frame is not None:
                    if _result(session).get("representative_is_completed_rep_peak"):
                        source = "완료 외회전 반복의 최고점"
                    else:
                        source = "관찰된 외회전 최고점 · 대표 평균에 사용하지 않은 동작" if _result(session).get("repetitions") else "관찰된 외회전 최고점 · 완료 반복 없음"
                    return path, f"분석 대표 프레임 · {source} (프레임 {peak_frame})"
                return path, "분석 대표 프레임 · 관찰 프레임이며 유효 완료 반복의 최고점으로 확정하지 못했습니다."
            if _dict(_result(session).get("versions")).get("metric") == COMFORT_METRIC_VERSION:
                caption = (
                    f"분석 대표 프레임 · 전체 영상에서 관찰된 팔 최대각 시점 (프레임 {peak_frame}, 부분 동작 포함)"
                    if peak_frame is not None
                    else "분석 대표 프레임 · 관찰 최대각 시점은 확보되지 않았습니다."
                )
                return path, caption
            caption = (
                f"분석 대표 프레임 · 유효 반복의 팔 최대 거상 시점 (프레임 {peak_frame})"
                if peak_frame is not None
                else "분석 대표 프레임 · 유효 반복의 최대 거상 시점은 확보되지 않았습니다."
            )
            return path, caption
    return (
        _artifact_path(data_dir, "videos", session.get("video_id"), "thumbnail.jpg"),
        ("영상 시작 대표 프레임 · 외회전 최고점을 나타내는 이미지는 아닙니다." if _is_external_rotation(session)
         else "영상 시작 대표 프레임 · 팔 최대 거상 시점을 나타내는 이미지는 아닙니다."),
    )


def _quality_reasons(reasons: Any) -> str:
    if not reasons:
        return "없음"
    part_labels = {"ear": "귀", "shoulder": "어깨", "elbow": "팔꿈치", "hip": "골반", "wrist": "손목"}
    suffixes = {
        "_missing_or_occluded": "가려졌거나 검출되지 않음",
        "_outside_frame": "영상 밖에 있음",
        "_near_frame_edge": "영상 가장자리에 가까움",
    }
    labels = []
    for reason in reasons:
        if reason in QUALITY_REASON_LABELS:
            labels.append(QUALITY_REASON_LABELS[reason])
            continue
        label = str(reason)
        # Legacy result reasons are readable, without reviving capture instructions.
        if "marker" in label or label.startswith("thorax_") or label == "reference_mode_none":
            labels.append("이전 측정 기준을 확보하지 못한 구간")
            continue
        for suffix, description in suffixes.items():
            if label.endswith(suffix):
                part = label[:-len(suffix)]
                # Use a particle-free label because Korean part names have
                # different final consonants (어깨/골반/팔꿈치).
                label = f"{part_labels.get(part, part)}: {description}"
                break
        labels.append(label)
    return "; ".join(labels)


def _chart(sessions: list[dict[str, Any]], name: str, width: float, font: str) -> Any:
    """A flowable chart with real time on x; missing observations break lines."""
    from reportlab.lib import colors
    from reportlab.platypus import Flowable

    class TrendChart(Flowable):
        def __init__(self) -> None:
            super().__init__()
            self.width = width
            self.height = 119

        def draw(self) -> None:
            canvas = self.canv
            left, right, bottom, top = 43.0, self.width - 12, 25.0, self.height - 24
            pain = name == "pain_during"
            values = [
                _number(_dict(item.get("symptoms")).get(name)) if pain else _metric_value(item, name)
                for item in sessions
            ]
            present = [value for value in values if value is not None]
            canvas.setFillColor(colors.HexColor("#0f172a"))
            canvas.setFont(font, 9)
            canvas.drawString(0, self.height - 11, "동작 중 어깨 통증 (점)" if pain else f"{_metric_label(sessions[0], name)} ({_unit(name)})")
            if not present:
                canvas.setFillColor(colors.HexColor("#64748b"))
                canvas.drawString(left, bottom + 24, "측정값 없음")
                return
            if pain:
                minimum, maximum = 0.0, 10.0
            else:
                lo, hi = min(present), max(present)
                padding = max(0.02 if name == "shoulder_rise_ratio" else 1.0, (hi - lo) * 0.15)
                minimum, maximum = (lo - padding, hi + padding) if name == "shoulder_rise_ratio" else (math.floor(lo - padding), math.ceil(hi + padding))
            times = [_timestamp(item) for item in sessions]
            first, last = min(times), max(times)
            xs = [
                (left + right) / 2 if first == last else left + (stamp - first) / (last - first) * (right - left)
                for stamp in times
            ]
            canvas.setFont(font, 7)
            for value in (minimum, (minimum + maximum) / 2, maximum):
                y = bottom + (value - minimum) / (maximum - minimum) * (top - bottom)
                canvas.setStrokeColor(colors.HexColor("#e2e8f0"))
                canvas.line(left, y, right, y)
                canvas.setFillColor(colors.HexColor("#64748b"))
                canvas.drawRightString(left - 6, y - 2, f"{value:g}")
            color = colors.HexColor("#d97706" if pain else "#0d9488")
            canvas.setStrokeColor(color)
            canvas.setFillColor(color)
            canvas.setLineWidth(1.2)
            previous = None
            for x, value in zip(xs, values):
                if value is None:
                    previous = None
                    continue
                y = bottom + (value - minimum) / (maximum - minimum) * (top - bottom)
                if previous is not None:
                    canvas.line(previous[0], previous[1], x, y)
                canvas.circle(x, y, 2, stroke=0, fill=1)
                previous = (x, y)
            # Keep sparse labels readable even when many observations have nearly
            # identical timestamps. Detailed timestamps remain in record blocks.
            label_indices = sorted({0, len(sessions) // 2, len(sessions) - 1})
            last_label_x = -100.0
            canvas.setFillColor(colors.HexColor("#64748b"))
            for index in label_indices:
                x = xs[index]
                if x - last_label_x < 70:
                    continue
                canvas.drawCentredString(x, bottom - 14, _date(sessions[index], short=True))
                last_label_x = x

    return TrendChart()


def export_pdf(sessions: list[dict[str, Any]], data_dir: Path) -> bytes:
    """Create a Korean PDF of stored results without interpreting causation."""
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_LEFT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.utils import ImageReader
    from reportlab.platypus import (
        Image, KeepTogether, PageBreak, SimpleDocTemplate, Spacer, Table, TableStyle,
    )

    sessions = _sorted_sessions(sessions)
    font = _pdf_font()
    output = io.BytesIO()
    document = SimpleDocTemplate(
        output, pagesize=A4, leftMargin=42, rightMargin=42, topMargin=38, bottomMargin=42,
        title="움직임 및 증상 기록", author="Team5", pageCompression=1,
    )
    base = ParagraphStyle(
        "Body", fontName=font, fontSize=9, leading=14, textColor=colors.HexColor("#334155"),
        wordWrap="CJK", alignment=TA_LEFT, spaceAfter=6,
    )
    title = ParagraphStyle("Title", parent=base, fontSize=19, leading=26, spaceAfter=12, keepWithNext=True)
    heading = ParagraphStyle("Heading", parent=base, fontSize=12, leading=18, spaceBefore=8, spaceAfter=8, keepWithNext=True)
    small = ParagraphStyle("Small", parent=base, fontSize=7.5, leading=11, textColor=colors.HexColor("#64748b"))
    cell = ParagraphStyle("Cell", parent=base, fontSize=8, leading=12, spaceAfter=0)
    story: list[Any] = [
        _paragraph("움직임 및 증상 기록", title),
        _paragraph(f"기록 {len(sessions)}개 · 생성 {datetime.now(ZoneInfo('Asia/Seoul')):%Y-%m-%d %H:%M} (한국 시간)", base),
        _paragraph(
            "이 보고서는 영상에서 관찰한 움직임과 사용자가 입력한 증상을 함께 제공합니다. "
            "지표는 각 동작의 촬영 방향과 계산법에 따른 2차원 관찰·추정값입니다. "
            "팔 거상각은 화면 수직선 기준이며 몸통 기울기를 보정한 값이 아닙니다. "
            "이전 기록은 당시 계산 기준과 저장된 값을 유지하며 서로 다른 기준의 각도를 같은 측정값으로 비교하지 않습니다. "
            "각도만으로 질환, 통증의 원인, 발생 확률 또는 치료 효과를 판정하지 않습니다.", base,
        ),
        _paragraph(
            "유효 분석 구간 비율은 관절 검출과 계산 가능 구간을 나타내며 정확도 확률이 아닙니다. "
            "측정 불가 값은 0으로 대체하지 않습니다. 별도 검증 결과가 없는 지표는 오차 검증 전으로 표시합니다.", small,
        ),
    ]
    if not sessions:
        story.append(_paragraph("선택한 참여자와 기간에 저장된 기록이 없습니다.", base))

    groups: dict[str, list[dict[str, Any]]] = {}
    for session in sessions:
        groups.setdefault(comparison_key(session), []).append(session)
    for index, (key, records) in enumerate(groups.items(), start=1):
        sample = records[0]
        setup = _dict(sample.get("setup"))
        story.extend([
            _paragraph(f"비교 그룹 {index} · 참여자 {_text(sample.get('participant_id'))}", heading),
            _paragraph(
                f"동작: {dict(shoulder_flexion='팔 앞으로 들기', shoulder_abduction='팔 옆으로 들기', shoulder_external_rotation='팔 바깥으로 돌리기').get(sample.get('movement_id'), _text(sample.get('movement_id')))} · "
                f"측정 팔: {'왼쪽' if setup.get('side') == 'left' else '오른쪽' if setup.get('side') == 'right' else '미입력'} · "
                f"기록 {len(records)}개 · 그룹 {key[:10]}", base,
            ),
            _paragraph(
                "참여자·동작·측정 측·촬영 조건·분석 버전이 같은 기록끼리 표시합니다. "
                "미입력 조건은 동일한 실제 촬영 환경을 보증하지 않습니다. 누락값에서는 선이 끊어집니다.", small,
            ),
        ])
        for name in (*_display_metrics(sample), "pain_during"):
            if name != "pain_during" and not any(name in _dict(_result(record).get("metrics")) for record in records):
                continue
            story.append(_chart(records, name, document.width, font))
        if index < len(groups):
            story.append(Spacer(1, 12))

    if sessions:
        story.append(PageBreak())
        story.append(_paragraph("개별 기록", title))
    for index, session in enumerate(sessions, start=1):
        setup = _dict(session.get("setup"))
        symptoms = _dict(session.get("symptoms"))
        analysis = _dict(session.get("analysis"))
        result = _result(session)
        status = analysis.get("status")
        story.extend([
            _paragraph(f"{index}. {_date(session)} · {_text(session.get('participant_id'))}", heading),
            _paragraph(f"기록 ID: {_text(session.get('id'))} · 분석: {STATUS_LABELS.get(status, '분석 연결 없음')}", small),
        ])
        if analysis.get("error"):
            story.append(_paragraph(f"분석 실패 사유: {_text(analysis['error'])}", base))
        table_data = [[_paragraph(label, cell) for label in ("지표", "대표값", "시작값", "시작 대비", "품질")]]
        for name in _display_metrics(session):
            metric = _metric(session, name)
            if not metric:
                continue
            quality = _dict(metric.get("quality"))
            table_data.append([_paragraph(value, cell) for value in (
                _metric_label(session, name), _decimal(_metric_value(session, name), _unit(name)), _decimal(metric.get("baseline"), _unit(name)),
                _decimal(metric.get("change"), _unit(name)), QUALITY_LABELS.get(quality.get("status"), "측정값 없음"),
            )])
        table = Table(table_data, colWidths=[document.width * ratio for ratio in (.32, .15, .15, .17, .21)], repeatRows=1, hAlign="LEFT")
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f0fdfa")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ("LINEBELOW", (0, 0), (-1, 0), .6, colors.HexColor("#99f6e4")),
            ("LINEBELOW", (0, 1), (-1, -1), .3, colors.HexColor("#e2e8f0")),
        ]))
        story.extend([table, Spacer(1, 6)])
        story.append(_paragraph(_baseline_description(session), small))
        version = _dict(result.get("versions")).get("metric")
        upper_body = version in ("upper-body-2d-v2", RAISED_METRIC_VERSION, COMFORT_METRIC_VERSION)
        if _is_external_rotation(session):
            peak_description = ("능동 외회전 대표값은 완료 반복별 관측 최대각의 산술평균입니다. 0.15초 연속 관측으로 뒷받침된 각도만 사용하며, 동작 최대 지점이 관측되지 않으면 대표값을 보류합니다. "
                                if version == "external-rotation-2d-v4" else "능동 외회전 대표값은 완료된 유효 반복별 최대각의 산술평균입니다. ")
            story.append(_paragraph(peak_description + "정면 영상의 아래팔 투영 길이비를 이용한 추정이며, 팔꿈치의 실제 90° 굽힘과 깊이는 이 영상만으로 확인하지 못합니다. 부분 동작은 완료 반복 평균에 넣지 않습니다.", small))
            observed = _dict(result.get("observed_motion"))
            if observed:
                story.append(_paragraph(f"관찰 최대 외회전각 {_decimal(observed.get('max_angle_deg'))} · 완료 동작 {_text(observed.get('completed_count'))}회 · 부분 동작 {_text(observed.get('partial_count'))}회 · 제외 동작 {_text(observed.get('excluded_count'))}회", base))
            reference = _dict(result.get("research_reference"))
            if reference:
                comparison = {"below": "미만", "at_or_above": "이상", "unavailable": "비교 불가"}.get(reference.get("threshold_comparison"), "비교 불가")
                story.append(_paragraph(f"오십견 연구 참고 기준 {_decimal(reference.get('threshold_deg'))}: {comparison}. 스마트폰 측정·진단 성능 검증 전의 문헌 기준 비교이며 질환 판정이 아닙니다. 근거 DOI: {_text(reference.get('doi'))}", small))
        elif version == COMFORT_METRIC_VERSION:
            story.append(_paragraph("편안한 범위 프로토콜의 팔 거상각 대표값은 완료 여부와 무관하게 전체 영상에서 관찰된 최대각입니다. 완료 반복과 부분 동작을 구분하고, 원인이 통증인지는 사용자 보고로 남깁니다. —는 측정값 또는 기준 자세가 없음을 뜻합니다.", small))
            observed = _dict(result.get("observed_motion"))
            if observed:
                story.append(_paragraph(f"관찰 최대 팔 각도 {_decimal(observed.get('max_angle_deg'))} · 영상 {_decimal(observed.get('max_time_s'), '초')} · 완료 동작 {_text(observed.get('completed_count'))}회 · 부분 동작 {_text(observed.get('partial_count'))}회", base))
            for attempt in result.get("attempts", []):
                kind = "완료" if attempt.get("status") == "completed" else "부분 동작"
                cause = {"recording_ended_before_return": "복귀 전 영상 종료", "tracking_gap": "관절 검출 누락",
                         "return_not_observed": "시작 위치로 복귀가 관찰되지 않음"}.get(attempt.get("reason"), "")
                phases = []
                for key, label in (("ascent", "상승"), ("descent", "하강")):
                    phase = _dict(attempt.get(key))
                    if phase.get("valid"):
                        phases.append(f"{label} 관찰 구간 {_decimal(phase.get('duration_s'), '초')}, 평균 속력 {_decimal(phase.get('mean_speed_deg_s'), '°/초')}")
                story.append(_paragraph(f"동작 {attempt.get('attempt_no')} · {kind}{' · ' + cause if cause else ''} · {_decimal(attempt.get('start_time_s'), '초')}–{_decimal(attempt.get('end_time_s'), '초')} · 관찰 최고 {_decimal(attempt.get('peak_angle_deg'))}" + (" · " + " / ".join(phases) if phases else ""), small))
        else:
            story.append(_paragraph(
                ("대표값은 유효 반복의 중앙값입니다. 상체 v2의 반복은 화면 수직 기준 팔 각도로 구분하며, "
                 "팔꿈치 각도는 팔 최대 거상 시점의 값입니다. 이전 분석의 상대 지표는 저장 당시 기준으로 보존합니다. "
                 if upper_body else "대표값은 유효 반복의 중앙값이며, 몸통·머리는 각 반복의 팔 최대 거상 시점 값입니다. ")
                + "시작 대비 값은 반복별 변화량의 중앙값입니다. —는 측정값 또는 기준 자세가 없음을 뜻합니다.", small,
            ))
        if version in (RAISED_METRIC_VERSION, COMFORT_METRIC_VERSION):
            story.append(_paragraph("반복 경계·각도·속도를 원시 관절 좌표에서 계산합니다. 관절 추정의 흔들림이 최대각과 속력에 영향을 줄 수 있으며 실제 촬영 자료를 이용한 오차 검증이 필요합니다.", small))
        for name in _display_metrics(session):
            quality = _dict(_metric(session, name).get("quality"))
            if not quality:
                continue
            ratio = _number(quality.get("valid_duration_ratio"))
            coverage = "—" if ratio is None else f"{ratio * 100:.1f}%"
            missing = _decimal(quality.get("longest_missing_seconds"), "초")
            validation = "오차 검증 전" if quality.get("validation_status", "unvalidated") == "unvalidated" else _text(quality.get("validation_status"))
            story.append(_paragraph(
                f"{_metric_label(session, name)}: 유효 분석 구간 {coverage}, 유효 반복 {_text(quality.get('valid_rep_count'))}회, "
                f"최장 누락 {missing}, 기준 자세 {'확보' if quality.get('baseline_valid') else '부족'}, {validation}. "
                f"제한 사유: {_quality_reasons(quality.get('reasons', []))}", small,
            ))
        dynamics = _dict(result.get("dynamics"))
        if dynamics:
            story.append(_paragraph("움직임 시간 · 능동 외회전 추정각" if _is_external_rotation(session) else "움직임 시간 · 화면 수직 기준 팔 각도", heading))
            phase_labels = {"ascent": "상승", "descent": "하강", "ascent_0_60": "상승 0–60°",
                            "ascent_60_120": "상승 60–120°", "descent_60_120": "하강 120–60°", "descent_0_60": "하강 60–0°"}
            for repetition in dynamics.get("repetitions", []):
                phase_text = []
                for key, label in phase_labels.items():
                    phase = _dict(repetition.get(key))
                    if phase.get("valid"):
                        detail = f"{_decimal(phase.get('duration_s'), '초')}, 평균 속력 {_decimal(phase.get('mean_speed_deg_s'), '°/초')}"
                        if phase.get("range_fully_traversed") is False:
                            detail += " (관찰된 일부 범위만)"
                    else:
                        detail = "측정 불가 · 구간 미완료 또는 검출 누락"
                    phase_text.append(f"{label}: {detail}")
                story.append(_paragraph(f"{repetition.get('rep_no')}회 — " + " · ".join(phase_text), small))
            story.append(_paragraph("시간·속도는 관찰된 동작 정보이며 통증·충돌 여부를 판정하지 않습니다.", small))
        story.extend([
            _paragraph(
                f"어깨 통증: 촬영 전 {_decimal(symptoms.get('pain_before'), '점')} / "
                f"동작 중 최대 {_decimal(symptoms.get('pain_during'), '점')} / "
                f"동작 후 {_decimal(symptoms.get('pain_after'), '점')} (0–10점, 사용자 보고)", base,
            ),
            _paragraph(f"촬영 전 통증 기록: {_pain_input_description(symptoms, 'before')}", small),
            *([_paragraph("촬영 전 어깨 통증 여부: "
                          + ("있음" if symptoms["shoulder_pain_before"] is True else "없음" if symptoms["shoulder_pain_before"] is False else "모름")
                          + (" · 정도 미입력" if symptoms["shoulder_pain_before"] is True and symptoms.get("pain_before") is None else ""), base)]
              if "shoulder_pain_before" in symptoms else []),
            _paragraph(f"촬영 후 통증 기록: {_pain_input_description(symptoms, 'after')}", small),
            *([_paragraph("촬영 후 어깨 통증 여부: "
                          + ("있음" if symptoms["shoulder_pain"] is True else "없음" if symptoms["shoulder_pain"] is False else "모름")
                          + (" · 정도 미입력" if symptoms["shoulder_pain"] is True and symptoms.get("pain_after") is None else ""), base)]
              if "shoulder_pain" in symptoms else []),
            _paragraph(_pain_onset_description(session), base),
            _paragraph("통증 발생 단계: " + (", ".join((EXTERNAL_ROTATION_PAIN_PHASE_LABELS if _is_external_rotation(session) else PAIN_PHASE_LABELS).get(phase, phase) for phase in symptoms.get("pain_phases", [])) or "미입력"), base),
            _paragraph(f"동작 후 통증 지속: {PAIN_DURATION_LABELS.get(symptoms.get('pain_after_duration'), '미입력')}", base),
            _paragraph(
                f"동작 수행 (사용자 보고): {COMPLETION_LABELS.get(symptoms.get('completion_status'), '미입력')} · "
                f"중단 이유: {STOP_REASON_LABELS.get(symptoms.get('stop_reason'), '미입력')}", base,
            ),
            _paragraph(f"통증 부위: {_text(symptoms.get('pain_regions', []))} · 부위별 점수: {_text(symptoms.get('group_pain'))}", base),
            *([_paragraph(f"기타 통증 부위: {_text(symptoms['other_pain_location'])}"
                          + (f" · 통증 {_decimal(symptoms['other_pain_score'], '점')}"
                             if symptoms.get("other_pain_score") is not None else ""), base)]
              if symptoms.get("other_pain_location") else []),
            _paragraph(f"목 통증 동반: {_text(symptoms.get('neck_pain'))} · 팔 저림: {_text(symptoms.get('arm_tingling'))}"
                       + (f" · 저림 강도 {_decimal(symptoms.get('arm_tingling_score'), '점')} (0–10점)"
                          if "arm_tingling_score" in symptoms else ""), base),
            _paragraph(f"상황: {_text(symptoms.get('situations', []))}", base),
            _paragraph(f"운동·치료: {_text(symptoms.get('treatments', []))} · 운동 기록: {_text(symptoms.get('exercise'))}", base),
            _paragraph(f"메모: {_text(symptoms.get('notes'))}", base),
        ])
        direction_labels = {"left": "왼쪽", "right": "오른쪽"}
        conditions = []
        setup_labels = {**SETUP_LABELS, **DEVICE_LABELS}
        if _is_external_rotation(session):
            setup_labels.update(EXTERNAL_ROTATION_SETUP_LABELS)
            setup_labels["side_view_confirmed"] = "정면 배치 확인 (사용자 보고)"
            setup_labels.pop("facing_direction", None)
        for key, label in setup_labels.items():
            value = setup.get(key)
            if key == "reference_mode":
                if value in (None, "none"):
                    continue
                value = "이전 표면 기준축"
            if key in ("side", "facing_direction"):
                value = direction_labels.get(value, value)
            elif key == "camera_facing":
                value = {"front": "전면", "back": "후면"}.get(value, value)
            conditions.append(f"{label}: {_text(value)}")
        story.append(_paragraph("촬영 조건 — " + " · ".join(conditions), small))
        story.append(_paragraph(f"촬영 메모: {_text(setup.get('notes'))}", small))
        versions = _dict(result.get("versions"))
        story.append(_paragraph("분석 버전 — " + _text(versions), small))
        story.append(_paragraph(f"영상 ID: {_text(session.get('video_id'))} · 분석 ID: {_text(session.get('analysis_id'))}", small))
        thumbnail, caption = _representative_image(Path(data_dir), session)
        if thumbnail is not None:
            try:
                image_width, image_height = ImageReader(str(thumbnail)).getSize()
                scale = min(document.width / image_width, 150 / image_height)
                image = Image(str(thumbnail), width=image_width * scale, height=image_height * scale)
                image.hAlign = "LEFT"
                story.append(KeepTogether([image, _paragraph(caption, small)]))
            except Exception:
                story.append(_paragraph("대표 프레임을 읽을 수 없어 이미지 표시를 생략했습니다.", small))
        story.append(Spacer(1, 12))

    def footer(canvas: Any, doc: Any) -> None:
        canvas.saveState()
        canvas.setFont(font, 7)
        canvas.setFillColor(colors.HexColor("#64748b"))
        canvas.drawString(42, 23, "Team5 · 움직임 및 사용자 보고 증상 기록")
        canvas.drawRightString(A4[0] - 42, 23, str(doc.page))
        canvas.restoreState()

    document.build(story, onFirstPage=footer, onLaterPages=footer)
    return output.getvalue()
