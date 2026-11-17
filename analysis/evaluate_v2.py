"""Exploratory two-rater and repeat-recording evaluation for marker-free v2 analyses.

Compares the worker's camera-vertical arm angle and elbow angle with blind manual
labels from `analysis.label_tool_v2`, and computes short-interval repeatability
(candidate MDC95) from the automatic values alone. A candidate MDC is never
promoted to clinical evidence. v1 records stay with `analysis.evaluate`.

Active external rotation (`external_rotation_deg`) is evaluated for repeatability,
unavailable rate and recording time only. Its accuracy needs a goniometer or 3D
reference (docs/external-rotation.md), so manual image labels are not used for it.

Two ways to describe the study:

1. App export (recommended): the records CSV from the app + the capture log sheet
   (docs/templates/capture-log-template.xlsx, or the same columns as CSV).
     python -m analysis.evaluate_v2 --records-csv records.csv --log log.xlsx --out out.json
   Optional: --frames-dir with the per-video frame CSVs ("frames-<analysis id>.csv")
   and --labels A.csv B.csv for accuracy. Without them only repeatability,
   unavailable rate and recording time are computed.

2. Manifest JSON with server analysis folders (result.json, frames.csv):
     python -m analysis.evaluate_v2 --manifest manifest.json --out out.json
   {"records": [{"session_id": "S1", "participant_id": "P1",
     "captured_at": "2026-11-17T10:00:00+09:00", "movement_id": "shoulder_flexion",
     "side": "right", "conditions": {"phone_reset": true}, "analysis_dir": "analyses/A1",
     "label_files": ["labels/A.csv", "labels/B.csv"], "repeat_pair_id": "P1-1117-flex", "trial": 1}]}
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
import json
from pathlib import Path
import re

import numpy as np

from analysis.evaluate import agreement, csv_rows, number
from analysis.label_tool_v2 import LABEL_VERSION
from analysis.protocols import (ABDUCTION_PROTOCOL, COMFORT_FLEXION_PROTOCOL, EXTERNAL_ROTATION_PROTOCOL, LEGACY_FLEXION_PROTOCOL,
                                RAISED_FLEXION_PROTOCOL)

METRICS = ("arm_elevation_deg", "elbow_angle_deg")
EXTERNAL_ROTATION_MOVEMENT = "shoulder_external_rotation"
EXTERNAL_ROTATION_METRICS = ("external_rotation_deg",)
# Every stored external-rotation version is readable; versions are grouped separately.
EXTERNAL_ROTATION_METRIC_VERSIONS = {f"external-rotation-2d-v{n}" for n in range(1, 5)}
V2_METRIC_VERSIONS = {"upper-body-2d-v2", "upper-body-2d-raised-raw-v1", "upper-body-2d-comfort-raw-v1"}
SUPPORTED_PROTOCOLS = {LEGACY_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL, COMFORT_FLEXION_PROTOCOL, ABDUCTION_PROTOCOL}
# The worker's representative value per protocol; manual peaks are summarised the same way.
MAXIMUM_PROTOCOLS = {COMFORT_FLEXION_PROTOCOL}
MIN_MDC_PAIRS = 10
DEFAULT_REPEAT_SECONDS = 600
RECORDING_TIME_GOAL_SECONDS = 180
KST = timezone(timedelta(hours=9))

# Capture log sheet: Korean headers as typed in the template.
LOG_COLUMNS = {
    "participant": "참여자", "date": "날짜", "time": "촬영 시각", "movement": "동작", "side": "팔", "trial": "회차",
    "analysis_id": "분석 ID", "phone_reset": "폰 재설치", "recording_seconds": "기록 시간(초)",
    "retakes": "재촬영 횟수", "outcome": "결과", "notes": "특이사항",
}
MOVEMENTS = {"앞으로 들기": "shoulder_flexion", "옆으로 들기": "shoulder_abduction",
             "바깥으로 돌리기": EXTERNAL_ROTATION_MOVEMENT, "외회전": EXTERNAL_ROTATION_MOVEMENT,
             "shoulder_flexion": "shoulder_flexion", "shoulder_abduction": "shoulder_abduction",
             EXTERNAL_ROTATION_MOVEMENT: EXTERNAL_ROTATION_MOVEMENT}
SIDES = {"왼팔": "left", "오른팔": "right", "왼쪽": "left", "오른쪽": "right", "left": "left", "right": "right"}
YES = {"예", "네", "o", "y", "yes", "true", "1"}
NO = {"아니오", "아니요", "x", "n", "no", "false", "0"}
OUTCOMES = ("정상", "분석 실패", "측정 불가")
EXAMPLE_MARK = "예시"


def metrics_for(movement_id: str) -> tuple[str, ...]:
    return EXTERNAL_ROTATION_METRICS if movement_id == EXTERNAL_ROTATION_MOVEMENT else METRICS


def manual_representative(peaks_by_rater: list[dict[int, list[float]]], protocol: str) -> float | None:
    """Average the two raters per repetition, then take the protocol's summary (max or median)."""
    shared = peaks_by_rater[0].keys() & peaks_by_rater[1].keys()
    per_rep = [(float(np.median(peaks_by_rater[0][rep])) + float(np.median(peaks_by_rater[1][rep]))) / 2 for rep in sorted(shared)]
    if not per_rep:
        return None
    return float(max(per_rep)) if protocol in MAXIMUM_PROTOCOLS else float(np.median(per_rep))


def check_result(session_id: str, side: str, result: dict) -> str:
    versions = result.get("versions") or {}
    if versions.get("protocol") == EXTERNAL_ROTATION_PROTOCOL:
        if versions.get("metric") not in EXTERNAL_ROTATION_METRIC_VERSIONS:
            raise ValueError(f"{session_id}: 지원하지 않는 외회전 계산 버전입니다 ({versions.get('metric')}).")
        if result.get("side") not in (None, "", side):
            raise ValueError(f"{session_id}: 기록표와 분석의 측정 팔이 다릅니다.")
        return versions["protocol"]
    if versions.get("metric") == "2d-angles-v1":
        raise ValueError(f"{session_id}: v1(어깨–골반 기준) 기록입니다. analysis.evaluate로 따로 평가하세요.")
    if versions.get("metric") not in V2_METRIC_VERSIONS or versions.get("protocol") not in SUPPORTED_PROTOCOLS:
        raise ValueError(f"{session_id}: 지원하지 않는 분석 버전입니다 ({versions.get('protocol')}, {versions.get('metric')}).")
    if (result.get("reference_mode") or "none") != "none":
        raise ValueError(f"{session_id}: 표식(aruco) 기록은 이 도구의 범위가 아닙니다.")
    if result.get("side") not in (None, "", side):
        raise ValueError(f"{session_id}: 기록표와 분석의 측정 팔이 다릅니다.")
    return versions["protocol"]


def validated_labels(session_id: str, side: str, label_sets: list[list[dict]]) -> list[list[dict]]:
    """Exactly two independent raters, v2 labels, same arm; otherwise no accuracy for this video."""
    raters = []
    for rows in label_sets:
        if any(row.get("metric_version") != LABEL_VERSION for row in rows):
            raise ValueError(f"{session_id}: v2 라벨(label_tool_v2)이 아닌 행이 있습니다.")
        if any(row.get("side") != side for row in rows):
            raise ValueError(f"{session_id}: 라벨의 측정 팔이 기록표와 다릅니다.")
        names = {row["measurer"] for row in rows}
        if len(names) > 1:
            raise ValueError(f"{session_id}: 라벨 파일마다 정확히 한 명의 라벨러가 필요합니다.")
        raters.extend(names)
    return label_sets if len(label_sets) == 2 and len(set(raters)) == 2 else []


def evaluate_items(items: list[dict], pool_sides: bool = False, max_repeat_seconds: float = DEFAULT_REPEAT_SECONDS,
                   warnings: list[str] | None = None) -> dict:
    """Each item: session_id, participant_id, captured (aware datetime), movement_id, side, conditions,
    pair_id, trial, result (dict or None), frames ({frame: row}), labels (list of two rater row lists or [])."""
    warnings = list(warnings or [])
    groups: dict[str, dict] = {}
    participants: set[str] = set()
    for item in items:
        session_id, participant, side = item["session_id"], item["participant_id"], item["side"]
        participants.add(participant)
        result = item["result"]
        protocol = check_result(session_id, side, result) if result else None
        if result and (protocol == EXTERNAL_ROTATION_PROTOCOL) != (item["movement_id"] == EXTERNAL_ROTATION_MOVEMENT):
            raise ValueError(f"{session_id}: 기록의 동작과 분석 프로토콜({protocol})이 다릅니다.")
        metrics = metrics_for(item["movement_id"])
        scope = {"movement_id": item["movement_id"], "conditions": item.get("conditions", {})}
        if result:
            scope["protocol"] = protocol
            scope["versions"] = result.get("versions", {})
        if not pool_sides:
            scope["side"] = side
        key = json.dumps(scope, sort_keys=True, ensure_ascii=False)
        group = groups.setdefault(key, {"scope": scope, "participants": set(), "sides": set(), "video_count": 0, "failed_video_count": 0,
                                        "labeled_frames": set(), "matched_frames": set(), "records": [],
                                        "metrics": {m: {"frames": [], "interrater": [], "representatives": [], "coverage": [], "unavailable": 0} for m in metrics}})
        group["participants"].add(participant)
        group["sides"].add(side)
        group["video_count"] += 1
        if result is None:
            group["failed_video_count"] += 1
            warnings.append(f"{session_id}: 분석 결과 없음 (측정 불가로 집계)")
            continue
        labels = item.get("labels") or []
        if labels and item["movement_id"] == EXTERNAL_ROTATION_MOVEMENT:
            warnings.append(f"{session_id}: 외회전은 화면 라벨로 정확도를 평가하지 않아 라벨을 무시함")
            labels = []
        for rows in labels:
            group["labeled_frames"].update((session_id, int(row["frame"])) for row in rows)
        stored = {"session_id": session_id, "participant_id": participant, "side": side, "captured": item["captured"],
                  "pair_id": item.get("pair_id"), "trial": item.get("trial"), "automatic": {}, "manual": {}}
        frames = item.get("frames") or {}
        for metric in metrics:
            target = group["metrics"][metric]
            entry = (result.get("metrics") or {}).get(metric) or {}
            quality = entry.get("quality") or {}
            automatic = number(entry.get("value")) if quality.get("status") != "unavailable" else None
            stored["automatic"][metric] = automatic
            stored["manual"][metric] = None
            if number(quality.get("valid_duration_ratio")) is not None:
                target["coverage"].append(number(quality.get("valid_duration_ratio")))
            target["unavailable"] += automatic is None
            if not labels:
                continue
            first = {(int(row["frame"]), row["tag"]): row for row in labels[0]}
            second = {(int(row["frame"]), row["tag"]): row for row in labels[1]}
            for label_key in first.keys() & second.keys():
                a, b = number(first[label_key][metric]), number(second[label_key][metric])
                if a is None or b is None:
                    continue
                target["interrater"].append((a, b))
                frame = frames.get(label_key[0])
                prediction = number(frame.get(f"{metric}_raw")) if frame else None
                if prediction is not None:
                    target["frames"].append((prediction, (a + b) / 2))
                    group["matched_frames"].add((session_id, label_key[0]))
            if not frames:
                warnings.append(f"{session_id}: 프레임 CSV가 없어 같은 프레임 비교 제외")
            peaks = []
            for rows in labels:
                by_rep = defaultdict(list)
                for row in rows:
                    value = number(row[metric])
                    if row["tag"] == "peak" and value is not None:
                        by_rep[int(row["rep_no"])].append(value)
                peaks.append(by_rep)
            manual = manual_representative(peaks, protocol)
            stored["manual"][metric] = manual
            if manual is not None and automatic is not None:
                target["representatives"].append((automatic, manual))
        group["records"].append(stored)

    output = []
    for group in groups.values():
        records = group.pop("records")
        group["participant_ids"] = sorted(group.pop("participants"))
        group["participant_count"] = len(group["participant_ids"])
        group["sides"] = sorted(group["sides"])
        group["unique_labeled_frame_count"] = len(group.pop("labeled_frames"))
        group["unique_matched_frame_count"] = len(group.pop("matched_frames"))
        repeat_pairs: dict[tuple, dict] = defaultdict(dict)
        for record in records:
            if record["pair_id"] and record["trial"] in (1, 2):
                pair_key = (record["participant_id"], record["side"], record["pair_id"])
                if record["trial"] in repeat_pairs[pair_key]:
                    raise ValueError(f"{record['pair_id']}: 같은 반복 촬영 쌍에 회차가 중복되었습니다.")
                repeat_pairs[pair_key][record["trial"]] = record
        for metric in list(group["metrics"]):
            details = group["metrics"][metric]
            repeats = []
            for pair in repeat_pairs.values():
                if set(pair) != {1, 2}:
                    continue
                a, b = pair[1], pair[2]
                elapsed = (b["captured"] - a["captured"]).total_seconds()
                if not 0 < elapsed <= max_repeat_seconds:
                    warnings.append(f"{a['session_id']}: 반복 촬영 간격 {elapsed:.0f}초가 허용 범위를 벗어나 제외")
                    continue
                if a["automatic"][metric] is not None and b["automatic"][metric] is not None:
                    repeats.append((b["automatic"][metric], a["automatic"][metric]))
            repeat_stats = agreement(repeats)
            sd = repeat_stats["sd_difference"]
            repeat_stats["sem"] = sd / np.sqrt(2) if sd is not None else None
            repeat_stats["mdc95_candidate"] = 1.96 * sd if sd is not None and repeat_stats["n"] >= MIN_MDC_PAIRS else None
            repeat_stats["mdc95"] = None
            repeat_stats["review_required"] = True
            repeat_stats["differences"] = [second - first for second, first in repeats]
            unavailable = details["unavailable"] + group["failed_video_count"]
            group["metrics"][metric] = {
                "unit": "deg", "same_frame": agreement(details["frames"]), "interrater": agreement(details["interrater"]),
                "representative": agreement(details["representatives"]), "short_interval_repeat": repeat_stats,
                "mean_valid_duration_ratio": float(np.mean(details["coverage"])) if details["coverage"] else None,
                "unavailable_video_count": unavailable, "unavailable_video_ratio": unavailable / group["video_count"],
                "validation_status": "unvalidated"}
        output.append(group)
    limitations = ["exploratory_only", "repeated_frames_are_not_independent_participants", "limits_of_agreement_uncertain_in_small_samples",
                   "mdc_requires_review_of_bias_distribution_and_conditions", "manual_labels_are_2d_joint_positions_not_true_rom",
                   "no_clinical_improvement_or_causality_inference"]
    if pool_sides:
        limitations.append("left_and_right_arms_of_one_person_pooled_not_independent")
    if any(group["scope"]["movement_id"] == EXTERNAL_ROTATION_MOVEMENT for group in output):
        limitations.append("external_rotation_is_repeatability_of_a_2d_estimate_accuracy_needs_goniometer_or_3d_reference")
    return {"schema_version": "exploratory-evaluation-v2", "label_version": LABEL_VERSION, "pool_sides": pool_sides,
            "participant_count": len(participants), "video_count": len(items), "groups": output,
            "warnings": sorted(set(warnings)), "limitations": limitations}


def evaluate(manifest_path: Path, pool_sides: bool = False, max_repeat_seconds: float = DEFAULT_REPEAT_SECONDS) -> dict:
    """Manifest + server analysis folders (result.json, frames.csv)."""
    manifest_path = manifest_path.resolve()
    records = json.loads(manifest_path.read_text(encoding="utf-8"))["records"]
    if len({record["session_id"] for record in records}) != len(records):
        raise ValueError("manifest의 session_id는 중복될 수 없습니다.")
    items = []
    for record in records:
        captured = datetime.fromisoformat(record["captured_at"])
        if captured.tzinfo is None:
            raise ValueError("captured_at에 시간대가 필요합니다.")
        analysis_dir = manifest_path.parent / record["analysis_dir"]
        result_path, frames_path = analysis_dir / "result.json", analysis_dir / "frames.csv"
        label_sets = [[row for row in csv_rows(manifest_path.parent / path) if row["session_id"] == record["session_id"]]
                      for path in record.get("label_files", [])]
        items.append({
            "session_id": record["session_id"], "participant_id": record["participant_id"], "captured": captured,
            "movement_id": record["movement_id"], "side": record["side"],
            "conditions": {k: v for k, v in record.get("conditions", {}).items() if k not in ("repeat_pair_id", "trial")},
            "pair_id": record.get("repeat_pair_id"), "trial": record.get("trial"),
            "result": json.loads(result_path.read_text(encoding="utf-8")) if result_path.exists() else None,
            "frames": {int(row["frame"]): row for row in csv_rows(frames_path)} if frames_path.exists() else {},
            "labels": validated_labels(record["session_id"], record["side"], label_sets) if label_sets else [],
        })
    return evaluate_items(items, pool_sides, max_repeat_seconds)


# ---------------------------------------------------------------- app export + capture log

def read_table(path: Path) -> list[dict]:
    """CSV (UTF-8) or the first sheet of an .xlsx file, header row first."""
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        try:
            from openpyxl import load_workbook
        except ImportError as error:  # pragma: no cover - depends on the local environment
            raise SystemExit("엑셀(.xlsx)을 읽으려면 openpyxl이 필요해요: pip install openpyxl  (또는 CSV로 저장해서 사용)") from error
        sheet = load_workbook(path, data_only=True).worksheets[0]
        rows = list(sheet.iter_rows(values_only=True))
        if not rows:
            return []
        header = [str(cell).strip() if cell is not None else "" for cell in rows[0]]
        return [dict(zip(header, row)) for row in rows[1:] if any(cell not in (None, "") for cell in row)]
    return [row for row in csv_rows(path) if any((value or "").strip() for value in row.values())]


def _text(value) -> str:
    return "" if value is None else str(value).strip()


def _parse_date(value) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = _text(value).replace(".", "-").replace("/", "-")
    match = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
    if not match:
        raise ValueError(f"날짜 형식을 읽을 수 없어요: {value!r} (예: 2026-11-17)")
    return date(*map(int, match.groups()))


def _parse_time(value) -> time:
    if isinstance(value, datetime):
        return value.time()
    if isinstance(value, time):
        return value
    if isinstance(value, (int, float)) and 0 <= value < 1:  # Excel fraction of a day
        minutes = round(value * 24 * 60)
        return time(minutes // 60, minutes % 60)
    match = re.fullmatch(r"(\d{1,2})[:시]\s*(\d{1,2})분?(?::(\d{1,2}))?", _text(value))
    if not match:
        raise ValueError(f"촬영 시각 형식을 읽을 수 없어요: {value!r} (예: 10:05)")
    return time(int(match.group(1)), int(match.group(2)), int(match.group(3) or 0))


def _parse_seconds(value) -> float | None:
    """'160', '2:40' (minutes:seconds) or an Excel time value."""
    if value in (None, ""):
        return None
    if isinstance(value, time):
        return value.hour * 3600 + value.minute * 60 + value.second
    if isinstance(value, (int, float)):
        return float(value)
    text = _text(value)
    match = re.fullmatch(r"(\d+):(\d{1,2})", text)
    if match:
        return int(match.group(1)) * 60 + int(match.group(2))
    match = re.fullmatch(r"(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?", text)
    if match and any(match.groups()):
        return int(match.group(1) or 0) * 60 + int(match.group(2) or 0)
    seconds = number(text)
    if seconds is None:
        raise ValueError(f"기록 시간 형식을 읽을 수 없어요: {value!r} (예: 160 또는 2:40)")
    return seconds


def _choice(value, mapping: dict, label: str, row_no: int) -> str:
    key = _text(value)
    if key.lower() in mapping:
        return mapping[key.lower()]
    if key in mapping:
        return mapping[key]
    raise ValueError(f"기록표 {row_no}행: {label} 값 {key!r}을 알 수 없어요 ({', '.join(k for k in mapping if not k.isascii())}).")


def _yes_no(value, row_no: int) -> bool | None:
    key = _text(value).lower()
    if not key:
        return None
    if key in YES:
        return True
    if key in NO:
        return False
    raise ValueError(f"기록표 {row_no}행: 폰 재설치는 예/아니오로 적어 주세요.")


def parse_log(rows: list[dict]) -> list[dict]:
    missing = [name for name in ("participant", "date", "time", "movement", "side", "trial", "analysis_id") if LOG_COLUMNS[name] not in (rows[0] if rows else {})]
    if rows and missing:
        raise ValueError(f"기록표에 없는 열: {', '.join(LOG_COLUMNS[name] for name in missing)}")
    entries = []
    for index, row in enumerate(rows, start=2):
        get = lambda name: row.get(LOG_COLUMNS[name])  # noqa: E731
        if _text(get("participant")).startswith(EXAMPLE_MARK):
            continue  # The template's grey example row.
        outcome = _text(get("outcome")) or "정상"
        if outcome not in OUTCOMES:
            raise ValueError(f"기록표 {index}행: 결과는 {', '.join(OUTCOMES)} 중 하나로 적어 주세요.")
        trial_text = _text(get("trial"))
        trial = int(float(trial_text)) if trial_text else None
        if trial not in (None, 1, 2):
            raise ValueError(f"기록표 {index}행: 회차는 1 또는 2로 적어 주세요.")
        retakes = number(get("retakes"))
        entries.append({
            "row": index, "participant": _text(get("participant")), "date": _parse_date(get("date")),
            "time": _parse_time(get("time")), "movement": _choice(get("movement"), MOVEMENTS, "동작", index),
            "side": _choice(get("side"), SIDES, "팔", index), "trial": trial,
            "analysis_id": _text(get("analysis_id")).lower(), "phone_reset": _yes_no(get("phone_reset"), index),
            "recording_seconds": _parse_seconds(get("recording_seconds")),
            "retakes": int(retakes) if retakes is not None else 0, "outcome": outcome, "notes": _text(get("notes")),
        })
        if not entries[-1]["participant"]:
            raise ValueError(f"기록표 {index}행: 참여자를 적어 주세요.")
    return entries


def _match(analysis_id: str, candidates: list[str], row_no: int) -> str | None:
    if not analysis_id:
        return None
    if len(analysis_id) < 6:
        raise ValueError(f"기록표 {row_no}행: 분석 ID는 앞 6자리 이상 적어 주세요.")
    found = [candidate for candidate in candidates if candidate.lower().startswith(analysis_id)]
    if len(found) > 1:
        raise ValueError(f"기록표 {row_no}행: 분석 ID {analysis_id}에 해당하는 기록이 여러 개예요. 더 길게 적어 주세요.")
    return found[0] if found else None


def result_from_export(row: dict) -> dict | None:
    """The records CSV keeps every field evaluation needs: versions, side, metric value and quality."""
    if _text(row.get("analysis_status")) != "completed":
        return None
    versions_text = _text(row.get("versions")).lstrip("'")
    metrics = {}
    for metric in metrics_for(_text(row.get("movement_id"))):
        metrics[metric] = {"value": number(row.get(f"{metric}_value")),
                           "quality": {"status": _text(row.get(f"{metric}_status")) or None,
                                       "valid_duration_ratio": number(row.get(f"{metric}_valid_duration_ratio"))}}
    return {"versions": json.loads(versions_text) if versions_text else {}, "side": _text(row.get("side")) or None,
            "reference_mode": _text(row.get("reference_mode")) or "none", "metrics": metrics}


def log_summary(entries: list[dict]) -> dict:
    seconds = [entry["recording_seconds"] for entry in entries if entry["recording_seconds"] is not None]
    outcomes = {outcome: sum(entry["outcome"] == outcome for entry in entries) for outcome in OUTCOMES}
    retakes = sum(entry["retakes"] for entry in entries)
    attempts = len(entries) + retakes
    return {
        "logged_recordings": len(entries), "outcomes": outcomes, "retakes": retakes,
        "first_attempt_success_ratio": (len(entries) - sum(1 for entry in entries if entry["retakes"] > 0)) / len(entries) if entries else None,
        "attempt_success_ratio": outcomes["정상"] / attempts if attempts else None,
        "recording_time": {
            "n": len(seconds), "goal_seconds": RECORDING_TIME_GOAL_SECONDS,
            "mean_seconds": float(np.mean(seconds)) if seconds else None,
            "median_seconds": float(np.median(seconds)) if seconds else None,
            "max_seconds": float(np.max(seconds)) if seconds else None,
            "within_goal_ratio": sum(value <= RECORDING_TIME_GOAL_SECONDS for value in seconds) / len(seconds) if seconds else None,
            "mean_within_goal": bool(np.mean(seconds) <= RECORDING_TIME_GOAL_SECONDS) if seconds else None,
        },
    }


def evaluate_export(records_csv: Path, log_path: Path, frames_dir: Path | None = None, label_files: list[Path] | None = None,
                    pool_sides: bool = False, max_repeat_seconds: float = DEFAULT_REPEAT_SECONDS) -> dict:
    """App records CSV + capture log, linked by the analysis ID typed in the log."""
    exported = {_text(row.get("analysis_id")).lower(): row for row in csv_rows(records_csv) if _text(row.get("analysis_id"))}
    entries = parse_log(read_table(log_path))
    frame_files = sorted(frames_dir.glob("*.csv")) if frames_dir else []
    label_rows = [csv_rows(path) for path in (label_files or [])]
    warnings: list[str] = []
    items = []
    for entry in entries:
        if entry["outcome"] == "분석 실패" and not entry["analysis_id"]:
            continue  # Never saved: counted in the log summary only.
        full_id = _match(entry["analysis_id"], list(exported), entry["row"])
        if entry["analysis_id"] and full_id is None:
            raise ValueError(f"기록표 {entry['row']}행: 분석 ID {entry['analysis_id']}를 앱 기록 CSV에서 찾지 못했어요.")
        row = exported.get(full_id) if full_id else None
        if row is not None:
            if _text(row.get("movement_id")) != entry["movement"]:
                raise ValueError(f"기록표 {entry['row']}행: 동작이 앱 기록과 달라요 ({row.get('movement_id')}).")
            if _text(row.get("side")) not in ("", entry["side"]):
                raise ValueError(f"기록표 {entry['row']}행: 팔이 앱 기록과 달라요 ({row.get('side')}).")
        session_id = entry["analysis_id"] or f"log-row-{entry['row']}"
        frames = {}
        if full_id and entry["movement"] != EXTERNAL_ROTATION_MOVEMENT:
            frame_file = next((path for path in frame_files if full_id in path.name.lower() or path.stem.lower().startswith(entry["analysis_id"])), None)
            if frame_file:
                frames = {int(frame["frame"]): frame for frame in csv_rows(frame_file)}
        label_sets = [[label for label in rows if _text(label.get("session_id")).lower() in (entry["analysis_id"], full_id or "")] for rows in label_rows]
        label_sets = [rows for rows in label_sets if rows]
        conditions = {} if entry["phone_reset"] is None else {"phone_reset": entry["phone_reset"]}
        items.append({
            "session_id": session_id, "participant_id": entry["participant"],
            "captured": datetime.combine(entry["date"], entry["time"], tzinfo=KST),
            "movement_id": entry["movement"], "side": entry["side"], "conditions": conditions,
            "pair_id": f"{entry['participant']}|{entry['date'].isoformat()}|{entry['movement']}|{entry['side']}" if entry["trial"] else None,
            "trial": entry["trial"], "result": result_from_export(row) if row else None, "frames": frames,
            "labels": validated_labels(session_id, entry["side"], label_sets) if label_sets else [],
        })
        if label_sets and not items[-1]["labels"]:
            warnings.append(f"{session_id}: 독립적인 두 라벨러 자료가 없어 정확도 계산 제외")
    output = evaluate_items(items, pool_sides, max_repeat_seconds, warnings)
    output["capture_log"] = log_summary(entries)
    return output


def print_summary(result: dict) -> None:
    def fmt(value, unit="°"):
        return "—" if value is None else f"{value:.1f}{unit}"
    for group in result["groups"]:
        scope = group["scope"]
        print(f"\n[{scope['movement_id']} · {scope.get('protocol', '분석 없음')} · {', '.join(group['sides'])}] 영상 {group['video_count']}개")
        for metric, data in group["metrics"].items():
            repeat = data["short_interval_repeat"]
            accuracy = ("정확도는 각도계·3D 비교 필요" if metric in EXTERNAL_ROTATION_METRICS
                        else f"같은 프레임 MAE {fmt(data['same_frame']['mae'])} (n={data['same_frame']['n']})")
            print(f"  {metric}: 반복쌍 {repeat['n']} · SEM {fmt(repeat['sem'])} · MDC95 후보 {fmt(repeat['mdc95_candidate'])}"
                  f" · {accuracy} · 측정 불가 {data['unavailable_video_ratio'] * 100:.0f}%")
    log = result.get("capture_log")
    if log:
        timing = log["recording_time"]
        print(f"\n기록 시간: 평균 {fmt(timing['mean_seconds'], '초')} · 3분 이내 {fmt((timing['within_goal_ratio'] or 0) * 100 if timing['n'] else None, '%')}"
              f" (n={timing['n']}) · 재촬영 {log['retakes']}회 · 결과 {log['outcomes']}")
    if result["warnings"]:
        print(f"\n경고 {len(result['warnings'])}건 (결과 파일의 warnings 참고)")


def main() -> None:
    parser = argparse.ArgumentParser(description="표식 없는 v2 기록의 반복측정(MDC 후보)·두 라벨러 정확도·기록 시간 탐색적 평가")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--records-csv", type=Path, help="앱에서 내보낸 기록 CSV")
    source.add_argument("--manifest", type=Path, help="서버 분석 폴더를 가리키는 manifest JSON")
    parser.add_argument("--log", type=Path, help="촬영 기록표 (.xlsx 또는 .csv). --records-csv와 함께 사용")
    parser.add_argument("--frames-dir", type=Path, help="앱에서 내려받은 영상별 프레임 CSV 폴더 (정확도 계산용)")
    parser.add_argument("--labels", type=Path, nargs="*", default=[], help="두 라벨러의 라벨 CSV (정확도 계산용)")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--pool-sides", action="store_true", help="왼팔·오른팔을 한 그룹으로 합쳐 계산 (같은 사람의 양팔은 독립이 아님)")
    parser.add_argument("--max-repeat-seconds", type=float, default=DEFAULT_REPEAT_SECONDS, help="반복 촬영 쌍의 최대 간격(초)")
    args = parser.parse_args()
    if args.records_csv:
        if not args.log:
            parser.error("--records-csv를 쓸 때는 --log(촬영 기록표)가 필요해요.")
        result = evaluate_export(args.records_csv, args.log, args.frames_dir, args.labels, args.pool_sides, args.max_repeat_seconds)
    else:
        result = evaluate(args.manifest, args.pool_sides, args.max_repeat_seconds)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    print_summary(result)
    print(f"\n평가 후보 결과 저장: {args.out}. MDC 사용 전 편향·분포·촬영 조건을 검토하세요.")


if __name__ == "__main__":
    main()
