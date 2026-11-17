"""Legacy v1 two-rater evaluation; rejects upper-body v2 measurement definitions.

For marker-free v2 recordings use `analysis.evaluate_v2` instead.

Never promotes a candidate MDC to clinical evidence.

Manifest: {"records": [{"session_id": "S1", "participant_id": "P1",
"captured_at": "2026-11-07T10:00:00+09:00", "movement_id": "shoulder_flexion",
"side": "right", "conditions": {}, "analysis_dir": "data/analyses/A1",
"label_files": ["data/labels/A.csv", "data/labels/B.csv"],
"repeat_pair_id": "P1-day1", "trial": 1}]}
Paths are relative to the manifest. Both raters must independently label matching
baseline/uniform frames and choose each repetition's peak; model output is hidden.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
import csv
from datetime import datetime
import json
import math
from pathlib import Path

import numpy as np

# Existing labels use the shoulder/hip axis, independently of the live pipeline.
METRICS = ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg")
LEGACY_METRIC_VERSION = "2d-angles-v1"


def number(value) -> float | None:
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (ValueError, TypeError):
        return None


def agreement(pairs: list[tuple[float, float]]) -> dict:
    if not pairs:
        return {"n": 0, "mae": None, "bias": None, "loa_lower": None, "loa_upper": None, "sd_difference": None}
    differences = np.asarray([pred - reference for pred, reference in pairs], dtype=float)
    mean = float(np.mean(differences))
    sd = float(np.std(differences, ddof=1)) if len(differences) > 1 else None
    return {"n": len(pairs), "mae": float(np.mean(np.abs(differences))), "bias": mean, "sd_difference": sd, "loa_lower": mean - 1.96 * sd if sd is not None else None, "loa_upper": mean + 1.96 * sd if sd is not None else None}


def csv_rows(path: Path) -> list[dict]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def evaluate(manifest_path: Path) -> dict:
    manifest_path = manifest_path.resolve()
    specification = json.loads(manifest_path.read_text(encoding="utf-8"))
    records = specification["records"]
    if len({record["session_id"] for record in records}) != len(records):
        raise ValueError("manifest의 session_id는 중복될 수 없습니다.")
    groups = {}
    participants = set()
    unique_labeled_frames = set()
    unique_matched_frames = set()
    warnings = []
    for record in records:
        session_id, participant = record["session_id"], record["participant_id"]
        participants.add(participant)
        captured = datetime.fromisoformat(record["captured_at"])
        if captured.tzinfo is None:
            raise ValueError("captured_at에 시간대가 필요합니다.")
        analysis_dir = manifest_path.parent / record["analysis_dir"]
        result_path = analysis_dir / "result.json"
        result = json.loads(result_path.read_text(encoding="utf-8")) if result_path.exists() else None
        if result is not None and result.get("versions", {}).get("metric") != LEGACY_METRIC_VERSION:
            raise ValueError(
                f"{session_id}: 이 평가 도구는 2d-angles-v1 기록 전용입니다. "
                "상체 v2의 화면 기준 지표를 기존 골반 기준 라벨과 비교할 수 없습니다. "
                "v1 manifest를 분리하고 신규 측정은 docs/validation.md의 v2 검증 항목을 따르세요."
            )
        if result is not None and result.get("side") != record["side"]:
            raise ValueError(f"{session_id}: manifest와 분석의 측정 측이 다릅니다.")
        scope = {"movement_id": record["movement_id"], "side": record["side"], "conditions": {k: v for k, v in record.get("conditions", {}).items() if k not in ("repeat_pair_id", "trial")}, "versions": result["versions"] if result else record.get("versions", {})}
        scope["facing_direction"] = result.get("facing_direction") if result else record.get("facing_direction")
        key = json.dumps(scope, sort_keys=True, ensure_ascii=False)
        if key not in groups:
            groups[key] = {"scope": scope, "participants": set(), "video_count": 0, "failed_video_count": 0, "decoded_frame_count": 0, "labeled_frames": set(), "matched_frames": set(), "metrics": {m: {"frames": [], "interrater": [], "representatives": [], "coverage": [], "unavailable": 0} for m in METRICS}, "records": []}
        group = groups[key]
        group["participants"].add(participant)
        group["video_count"] += 1
        if result is None:
            group["failed_video_count"] += 1
            warnings.append(f"{session_id}: 분석 결과 없음")
            continue
        frames = {int(row["frame"]): row for row in csv_rows(analysis_dir / "frames.csv")}
        group["decoded_frame_count"] += len(frames)
        labels = []
        raters = []
        for path in record.get("label_files", []):
            rows = [row for row in csv_rows(manifest_path.parent / path) if row["session_id"] == session_id]
            if any(row.get("metric_version") not in (None, "", LEGACY_METRIC_VERSION) for row in rows):
                raise ValueError(f"{session_id}: v1 평가에 다른 계산 버전의 라벨을 사용할 수 없습니다.")
            labeled = {(session_id, int(row["frame"])) for row in rows}
            group["labeled_frames"].update(labeled)
            unique_labeled_frames.update(labeled)
            names = {row["measurer"] for row in rows}
            if len(names) != 1:
                raise ValueError(f"{session_id}: 라벨 파일마다 정확히 한 명의 라벨러가 필요합니다.")
            raters.append(next(iter(names)))
            labels.append(rows)
        if len(labels) != 2 or len(set(raters)) != 2:
            warnings.append(f"{session_id}: 독립적인 두 라벨러 자료가 없어 오차 계산 제외")
            labels = []
        stored = {"session_id": session_id, "participant_id": participant, "captured": captured, "pair_id": record.get("repeat_pair_id"), "trial": record.get("trial"), "automatic": {}, "manual": {}}
        for metric in METRICS:
            target = group["metrics"][metric]
            automatic = number(result["metrics"][metric]["value"])
            stored["automatic"][metric] = automatic
            stored["manual"][metric] = None
            target["coverage"].append(result["metrics"][metric]["quality"]["valid_duration_ratio"])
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
                    unique_matched_frames.add((session_id, label_key[0]))
            # Independent manual peak selection is evaluated separately from same-frame angles.
            per_rater = []
            for rows in labels:
                peaks = defaultdict(list)
                for row in rows:
                    value = number(row[metric])
                    if row["tag"] == "peak" and value is not None:
                        peaks[int(row["rep_no"])].append(value)
                per_rater.append(peaks)
            shared_reps = per_rater[0].keys() & per_rater[1].keys()
            means = [(float(np.median(per_rater[0][rep])) + float(np.median(per_rater[1][rep]))) / 2 for rep in sorted(shared_reps)]
            if means:
                manual = float(np.median(means))
                stored["manual"][metric] = manual
                if automatic is not None:
                    target["representatives"].append((automatic, manual))
        group["records"].append(stored)
    output = []
    for group in groups.values():
        items = group.pop("records")
        group["participant_ids"] = sorted(group.pop("participants"))
        group["participant_count"] = len(group["participant_ids"])
        group["unique_labeled_frame_count"] = len(group.pop("labeled_frames"))
        group["unique_matched_frame_count"] = len(group.pop("matched_frames"))
        group["matched_metric_observation_count"] = sum(len(details["frames"]) for details in group["metrics"].values())
        for metric in METRICS:
            details = group["metrics"][metric]
            repeat_pairs = defaultdict(dict)
            for item in items:
                if item["pair_id"] and item["trial"] in (1, 2):
                    pair_key = (item["participant_id"], item["pair_id"])
                    if item["trial"] in repeat_pairs[pair_key]:
                        raise ValueError("같은 반복 촬영 쌍에 trial이 중복되었습니다.")
                    repeat_pairs[pair_key][item["trial"]] = item
            repeats = []
            for pair in repeat_pairs.values():
                if set(pair) != {1, 2}:
                    continue
                a, b = pair[1], pair[2]
                elapsed = (b["captured"] - a["captured"]).total_seconds()
                if not 0 < elapsed <= 600:
                    warnings.append(f"{a['session_id']}: 반복 촬영 간격이 10분을 벗어나 제외")
                    continue
                v1, v2 = a["automatic"][metric], b["automatic"][metric]
                if v1 is not None and v2 is not None:
                    repeats.append((v2, v1))
            deltas = []
            by_participant = defaultdict(list)
            for item in items:
                if item["trial"] == 1:
                    by_participant[item["participant_id"]].append(item)
            for values in by_participant.values():
                ordered = sorted(values, key=lambda x: x["captured"])
                for a, b in zip(ordered, ordered[1:]):
                    if a["captured"].date() == b["captured"].date():
                        continue
                    va, vb, ma, mb = a["automatic"][metric], b["automatic"][metric], a["manual"][metric], b["manual"][metric]
                    if all(value is not None for value in (va, vb, ma, mb)):
                        deltas.append((vb - va, mb - ma))
            repeat_stats = agreement(repeats)
            repeat_stats["mdc95_candidate"] = 1.96 * repeat_stats["sd_difference"] if repeat_stats["n"] >= 10 else None
            repeat_stats["mdc95"] = None
            repeat_stats["review_required"] = True
            repeat_stats["differences"] = [second - first for second, first in repeats]
            unavailable = details["unavailable"] + group["failed_video_count"]
            group["metrics"][metric] = {"unit": "deg", "same_frame": agreement(details["frames"]), "interrater": agreement(details["interrater"]), "representative": agreement(details["representatives"]), "daily_change": agreement(deltas), "short_interval_repeat": repeat_stats, "mean_valid_duration_ratio": float(np.mean(details["coverage"])) if details["coverage"] else None, "unavailable_video_count": unavailable, "unavailable_video_ratio": unavailable / group["video_count"], "validation_status": "unvalidated"}
        output.append(group)
    return {"schema_version": "exploratory-evaluation-v1", "participant_count": len(participants), "video_count": len(records), "decoded_frame_count": sum(group["decoded_frame_count"] for group in output), "unique_labeled_frame_count": len(unique_labeled_frames), "unique_matched_frame_count": len(unique_matched_frames), "matched_metric_observation_count": sum(group["matched_metric_observation_count"] for group in output), "groups": output, "warnings": sorted(set(warnings)), "limitations": ["exploratory_only", "repeated_frames_are_not_independent_participants", "limits_of_agreement_uncertain_in_small_samples", "mdc_requires_review_of_bias_distribution_and_conditions", "no_clinical_improvement_or_causality_inference"]}


def main() -> None:
    parser = argparse.ArgumentParser(description="기존 v1 전용 두 라벨러·짧은 간격 반복촬영 탐색적 평가 (상체 v2 미지원)")
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    result = evaluate(args.manifest)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    print(f"평가 후보 결과 저장: {args.out}. MDC 사용 전 편향·분포·촬영 조건을 검토하세요.")


if __name__ == "__main__":
    main()
