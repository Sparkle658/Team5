"""v2 evaluation tooling: label angles match the worker, protocol representatives, MDC from repeats."""
from __future__ import annotations

import csv
import json
import math
from pathlib import Path

import numpy as np
import pytest

from analysis.common import KEYPOINT_NAMES
from analysis.evaluate_v2 import evaluate, manual_representative
from analysis.label_tool_v2 import LABEL_VERSION, build_row, label_metrics
from analysis.metrics import calculate_metrics

COMFORT = {"protocol": "upper-body-side-comfort-v1", "metric": "upper-body-2d-comfort-raw-v1"}
ABDUCTION = {"protocol": "upper-body-front-abduction-v1", "metric": "upper-body-2d-v2"}
EXTERNAL_ROTATION = {"protocol": "upper-body-front-external-rotation-v1", "metric": "external-rotation-2d-v4"}


def test_label_angles_use_the_worker_formula():
    points = {"shoulder": (300, 200), "elbow": (380, 260), "wrist": (450, 230)}
    kp = np.zeros((17, 3))
    for part, (x, y) in points.items():
        kp[KEYPOINT_NAMES.index(f"right_{part}")] = (x, y, 0.99)
    worker, _ = calculate_metrics(kp, "right", "left", 720, 1280)
    labels = label_metrics(points, "right", 720, 1280)
    assert labels["arm_elevation_deg"] == pytest.approx(worker["arm_elevation_deg"])
    assert labels["elbow_angle_deg"] == pytest.approx(worker["elbow_angle_deg"])
    # Arm straight down is 0°, horizontal is 90°, without a wrist there is no elbow angle.
    assert label_metrics({"shoulder": (100, 100), "elbow": (100, 200), "wrist": None}, "left", 720, 1280) == {"arm_elevation_deg": pytest.approx(0), "elbow_angle_deg": None}
    assert label_metrics({"shoulder": (100, 100), "elbow": (200, 100)}, "left", 720, 1280)["arm_elevation_deg"] == pytest.approx(90)
    row = build_row("S1", 10, 0.33, "A", "right", "uniform", 2, points, 720, 1280)
    assert row["rep_no"] == 0 and row["metric_version"] == LABEL_VERSION and row["wrist_x"] == 450


def test_manual_representative_follows_protocol():
    raters = [{1: [150.0], 2: [160.0], 3: [140.0]}, {1: [152.0], 2: [158.0], 3: [142.0]}]
    assert manual_representative(raters, COMFORT["protocol"]) == pytest.approx(159)
    assert manual_representative(raters, ABDUCTION["protocol"]) == pytest.approx(151)
    assert manual_representative([{1: [150.0]}, {}], COMFORT["protocol"]) is None


def write_analysis(root: Path, name: str, versions: dict, value: float | None, frames: dict[int, float], side: str = "right") -> str:
    folder = root / "analyses" / name
    folder.mkdir(parents=True)
    quality = {"status": "available" if value is not None else "unavailable", "valid_duration_ratio": 0.95}
    result = {"versions": versions, "side": side, "reference_mode": "none",
              "metrics": {"arm_elevation_deg": {"value": value, "quality": quality}, "elbow_angle_deg": {"value": 170.0, "quality": quality}}}
    (folder / "result.json").write_text(json.dumps(result), encoding="utf-8")
    with (folder / "frames.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["frame", "arm_elevation_deg_raw", "elbow_angle_deg_raw"])
        writer.writeheader()
        for frame, angle in frames.items():
            writer.writerow({"frame": frame, "arm_elevation_deg_raw": angle, "elbow_angle_deg_raw": 170})
    return f"analyses/{name}"


def write_labels(root: Path, name: str, measurer: str, session_id: str, rows: list[tuple[int, str, int, float]], side: str = "right") -> str:
    path = root / "labels" / f"{name}.csv"
    path.parent.mkdir(exist_ok=True)
    existing = list(csv.DictReader(path.open(encoding="utf-8-sig"))) if path.exists() else []
    fields = ["session_id", "frame", "measurer", "side", "tag", "rep_no", "metric_version", "arm_elevation_deg", "elbow_angle_deg"]
    with path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(existing)
        for frame, tag, rep, angle in rows:
            writer.writerow({"session_id": session_id, "frame": frame, "measurer": measurer, "side": side, "tag": tag, "rep_no": rep,
                             "metric_version": LABEL_VERSION, "arm_elevation_deg": angle, "elbow_angle_deg": 168})
    return f"labels/{name}.csv"


def record(session_id: str, analysis_dir: str, minute: int, pair: str | None = None, trial: int | None = None, side: str = "right", **extra) -> dict:
    return {"session_id": session_id, "participant_id": "P1", "captured_at": f"2026-11-17T10:{minute:02d}:00+09:00",
            "movement_id": "shoulder_flexion", "side": side, "conditions": {"phone_reset": True}, "analysis_dir": analysis_dir,
            "repeat_pair_id": pair, "trial": trial, **extra}


def run(root: Path, records: list[dict], **options) -> dict:
    manifest = root / "manifest.json"
    manifest.write_text(json.dumps({"records": records}), encoding="utf-8")
    return evaluate(manifest, **options)


def test_same_frame_accuracy_and_representative(tmp_path):
    analysis = write_analysis(tmp_path, "A1", COMFORT, 161.0, {10: 30.0, 50: 158.0, 90: 161.0})
    a = write_labels(tmp_path, "A", "A", "S1", [(10, "uniform", 0, 28.0), (50, "peak", 1, 156.0), (90, "peak", 2, 160.0)])
    b = write_labels(tmp_path, "B", "B", "S1", [(10, "uniform", 0, 30.0), (50, "peak", 1, 154.0), (90, "peak", 2, 158.0)])
    output = run(tmp_path, [record("S1", analysis, 0, label_files=[a, b])])
    arm = output["groups"][0]["metrics"]["arm_elevation_deg"]
    # Same frames: predictions 30/158/161 vs rater means 29/155/159.
    assert arm["same_frame"]["n"] == 3
    assert arm["same_frame"]["mae"] == pytest.approx((1 + 3 + 2) / 3)
    assert arm["interrater"]["mae"] == pytest.approx(2)
    # Comfort uses the maximum repetition: automatic 161 vs manual 159.
    assert arm["representative"]["mae"] == pytest.approx(2)


def test_repeat_pairs_give_candidate_mdc_only_with_ten_pairs(tmp_path):
    differences = [4, -3, 0, 6, -3, 2, -1, 5, -4, 1]
    records = []
    for i, diff in enumerate(differences):
        records.append(record(f"S{i}a", write_analysis(tmp_path, f"R{i}a", ABDUCTION, 150.0, {}), 0, f"day{i}", 1))
        records.append(record(f"S{i}b", write_analysis(tmp_path, f"R{i}b", ABDUCTION, 150.0 + diff, {}), 5, f"day{i}", 2))
    repeat = run(tmp_path, records)["groups"][0]["metrics"]["arm_elevation_deg"]["short_interval_repeat"]
    sd = float(np.std(differences, ddof=1))
    assert repeat["n"] == 10
    assert repeat["mdc95_candidate"] == pytest.approx(1.96 * sd)
    assert repeat["sem"] == pytest.approx(sd / math.sqrt(2))
    assert repeat["mdc95"] is None and repeat["review_required"] is True
    nine = run(tmp_path, records[:18])["groups"][0]["metrics"]["arm_elevation_deg"]["short_interval_repeat"]
    assert nine["n"] == 9 and nine["mdc95_candidate"] is None


def test_repeat_interval_limit_and_unavailable_videos(tmp_path):
    first = write_analysis(tmp_path, "X1", ABDUCTION, 150.0, {})
    late = write_analysis(tmp_path, "X2", ABDUCTION, 155.0, {})
    failed = write_analysis(tmp_path, "X3", ABDUCTION, None, {})
    output = run(tmp_path, [record("S1", first, 0, "d1", 1), record("S2", late, 20, "d1", 2), record("S3", failed, 30)])
    arm = output["groups"][0]["metrics"]["arm_elevation_deg"]
    assert arm["short_interval_repeat"]["n"] == 0
    assert any("허용 범위" in warning for warning in output["warnings"])
    assert arm["unavailable_video_count"] == 1
    assert run(tmp_path, [record("S1", first, 0, "d1", 1), record("S2", late, 20, "d1", 2)], max_repeat_seconds=1800)["groups"][0]["metrics"]["arm_elevation_deg"]["short_interval_repeat"]["n"] == 1


def test_sides_are_grouped_separately_unless_pooled(tmp_path):
    right = write_analysis(tmp_path, "L1", ABDUCTION, 150.0, {}, side="right")
    left = write_analysis(tmp_path, "L2", ABDUCTION, 148.0, {}, side="left")
    records = [record("S1", right, 0), record("S2", left, 1, side="left")]
    assert len(run(tmp_path, records)["groups"]) == 2
    pooled = run(tmp_path, records, pool_sides=True)
    assert len(pooled["groups"]) == 1 and pooled["groups"][0]["sides"] == ["left", "right"]
    assert "left_and_right_arms_of_one_person_pooled_not_independent" in pooled["limitations"]


@pytest.mark.parametrize("versions, movement, message", [
    ({"protocol": "shoulder-flexion-side-v1", "metric": "2d-angles-v1"}, "shoulder_flexion", "analysis.evaluate"),
    ({"protocol": "upper-body-front-external-rotation-v1", "metric": "external-rotation-2d-v9"}, "shoulder_external_rotation", "외회전 계산 버전"),
    (EXTERNAL_ROTATION, "shoulder_flexion", "동작과 분석 프로토콜"),
])
def test_unsupported_or_mismatched_records_are_rejected(tmp_path, versions, movement, message):
    analysis = write_analysis(tmp_path, "V", versions, 150.0, {})
    with pytest.raises(ValueError, match=message):
        run(tmp_path, [record("S1", analysis, 0, movement_id=movement)])


# ---------------------------------------------------------------- app export + capture log

from analysis.evaluate_v2 import evaluate_export, parse_log  # noqa: E402

LOG_HEADER = ["참여자", "날짜", "촬영 시각", "동작", "팔", "회차", "분석 ID", "폰 재설치", "기록 시간(초)", "재촬영 횟수", "결과", "특이사항"]


def write_export(root: Path, rows: list[dict]) -> Path:
    path = root / "records.csv"
    fields = ["session_id", "participant_id", "captured_at", "movement_id", "analysis_id", "analysis_status", "side", "reference_mode", "versions",
              "arm_elevation_deg_value", "arm_elevation_deg_status", "arm_elevation_deg_valid_duration_ratio",
              "elbow_angle_deg_value", "elbow_angle_deg_status", "elbow_angle_deg_valid_duration_ratio",
              "external_rotation_deg_value", "external_rotation_deg_status", "external_rotation_deg_valid_duration_ratio"]
    with path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow({"session_id": "x", "participant_id": "uuid", "captured_at": "2026-11-17", "analysis_status": "completed",
                             "reference_mode": "none", "arm_elevation_deg_status": "available", "arm_elevation_deg_valid_duration_ratio": 0.95,
                             "elbow_angle_deg_value": 170, "elbow_angle_deg_status": "available", "elbow_angle_deg_valid_duration_ratio": 0.95, **row})
    return path


def write_log(root: Path, rows: list[list]) -> Path:
    path = root / "log.csv"
    with path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(LOG_HEADER)
        writer.writerows(rows)
    return path


def export_row(analysis_id: str, value, movement="shoulder_abduction", versions=ABDUCTION, side="right", **extra) -> dict:
    return {"analysis_id": analysis_id, "movement_id": movement, "side": side, "versions": json.dumps(versions), "arm_elevation_deg_value": value, **extra}


def test_export_and_log_give_mdc_and_recording_time_without_server_files(tmp_path):
    differences = [4, -3, 0, 6, -3, 2, -1, 5, -4, 1]
    exports, log = [], []
    for day, diff in enumerate(differences, start=1):
        first, second = f"a{day:02d}000000-1111", f"b{day:02d}000000-2222"
        exports += [export_row(first, 150.0), export_row(second, 150.0 + diff)]
        log += [["P1", f"2026-11-{day:02d}", "10:00", "옆으로 들기", "오른팔", 1, first[:8], "예", "2:30", 0, "정상", ""],
                ["P1", f"2026-11-{day:02d}", "10:06", "옆으로 들기", "오른팔", 2, second[:8], "예", 200, 1, "정상", "팔 잘림"]]
    log.append(["P1", "2026-11-11", "10:20", "옆으로 들기", "오른팔", "", "", "예", 170, 2, "분석 실패", "저장 전 중단"])
    output = evaluate_export(write_export(tmp_path, exports), write_log(tmp_path, log))
    group = output["groups"][0]
    repeat = group["metrics"]["arm_elevation_deg"]["short_interval_repeat"]
    assert group["video_count"] == 20 and group["scope"]["conditions"] == {"phone_reset": True}
    assert repeat["n"] == 10
    assert repeat["mdc95_candidate"] == pytest.approx(1.96 * float(np.std(differences, ddof=1)))
    timing = output["capture_log"]["recording_time"]
    assert timing["n"] == 21 and timing["mean_seconds"] == pytest.approx((150 * 10 + 200 * 10 + 170) / 21)
    assert timing["within_goal_ratio"] == pytest.approx(11 / 21)
    assert output["capture_log"]["outcomes"] == {"정상": 20, "분석 실패": 1, "측정 불가": 0}
    assert output["capture_log"]["retakes"] == 12


def test_export_accuracy_uses_frame_files_and_labels_by_analysis_id(tmp_path):
    analysis_id = "c0ffee12-aaaa-bbbb"
    records = write_export(tmp_path, [export_row(analysis_id, 161.0, movement="shoulder_flexion", versions=COMFORT)])
    log = write_log(tmp_path, [["P1", "2026.11.17", "9:05", "앞으로 들기", "오른팔", 1, "C0FFEE12", "아니오", 140, 0, "정상", ""]])
    frames_dir = tmp_path / "frames"
    frames_dir.mkdir()
    with (frames_dir / f"frames-{analysis_id}.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["frame", "arm_elevation_deg_raw", "elbow_angle_deg_raw"])
        writer.writeheader()
        writer.writerows([{"frame": 10, "arm_elevation_deg_raw": 30, "elbow_angle_deg_raw": 170}, {"frame": 90, "arm_elevation_deg_raw": 161, "elbow_angle_deg_raw": 170}])
    a = tmp_path / write_labels(tmp_path, "A", "A", "c0ffee12", [(10, "uniform", 0, 28.0), (90, "peak", 1, 160.0)])
    b = tmp_path / write_labels(tmp_path, "B", "B", "c0ffee12", [(10, "uniform", 0, 30.0), (90, "peak", 1, 158.0)])
    arm = evaluate_export(records, log, frames_dir, [a, b])["groups"][0]["metrics"]["arm_elevation_deg"]
    assert arm["same_frame"]["n"] == 2 and arm["same_frame"]["mae"] == pytest.approx((1 + 2) / 2)
    assert arm["representative"]["mae"] == pytest.approx(2)


@pytest.mark.parametrize("change, message", [
    ({"movement": "앞으로 들기"}, "동작이 앱 기록과"),
    ({"analysis_id": "zzzzzzzz"}, "찾지 못했어요"),
    ({"analysis_id": "abc"}, "6자리"),
    ({"time": "열시"}, "촬영 시각"),
    ({"trial": 3}, "회차"),
])
def test_log_mistakes_are_reported_with_the_row(tmp_path, change, message):
    values = {"participant": "P1", "date": "2026-11-17", "time": "10:00", "movement": "옆으로 들기", "side": "오른팔", "trial": 1,
              "analysis_id": "d00d0000", "reset": "예", "seconds": 120, "retakes": 0, "outcome": "정상", "notes": "", **change}
    records = write_export(tmp_path, [export_row("d00d0000-1234", 150.0)])
    log = write_log(tmp_path, [list(values.values())])
    with pytest.raises(ValueError, match=message):
        evaluate_export(records, log)


def test_log_reads_excel_style_values():
    from datetime import date, time
    entry = parse_log([dict(zip(LOG_HEADER, ["P2", date(2026, 11, 18), time(14, 30), "앞으로 들기", "왼팔", 2.0, "ABCDEF12", "네", "2분 10초", None, None, None]))])[0]
    assert entry["date"] == date(2026, 11, 18) and entry["time"] == time(14, 30)
    assert entry["side"] == "left" and entry["trial"] == 2 and entry["recording_seconds"] == 130 and entry["outcome"] == "정상"


def test_capture_log_template_reads_through_openpyxl(tmp_path):
    openpyxl = pytest.importorskip("openpyxl")
    template = Path(__file__).resolve().parents[1] / "docs" / "templates" / "capture-log-template.xlsx"
    workbook = openpyxl.load_workbook(template)
    assert workbook.sheetnames[0] == "촬영 기록"
    assert [cell.value for cell in workbook.worksheets[0][1]] == LOG_HEADER
    # Copy the example rows into the first sheet, as a participant would type them.
    sheet, example = workbook.worksheets[0], workbook["작성 예시"]
    for row in example.iter_rows(min_row=2, values_only=True):
        sheet.append(row)
    filled = tmp_path / "log.xlsx"
    workbook.save(filled)
    records = write_export(tmp_path, [export_row("3f2a1b9c-0000", 160.0, movement="shoulder_flexion", versions=COMFORT),
                                      export_row("8c1d77e0-0000", 150.0), export_row("5b90aa31-0000", 158.0, movement="shoulder_flexion", versions=COMFORT)])
    output = evaluate_export(records, filled)
    flexion = next(group for group in output["groups"] if group["scope"]["movement_id"] == "shoulder_flexion")
    assert flexion["metrics"]["arm_elevation_deg"]["short_interval_repeat"]["differences"] == [-2.0]
    assert output["capture_log"]["logged_recordings"] == 4 and output["capture_log"]["outcomes"]["분석 실패"] == 1


def test_template_example_row_is_ignored():
    pytest.importorskip("openpyxl")
    from analysis.evaluate_v2 import read_table
    template = Path(__file__).resolve().parents[1] / "docs" / "templates" / "capture-log-template.xlsx"
    rows = read_table(template)
    assert rows and rows[0]["참여자"] == "예시"
    assert parse_log(rows) == []


def test_external_rotation_gives_mdc_from_export_and_ignores_labels(tmp_path):
    differences = [3, -2, 0, 4, -5, 1, 2, -1, 3, -2]
    exports, log = [], []
    for day, diff in enumerate(differences, start=1):
        first, second = f"e{day:02d}000000-1111", f"f{day:02d}000000-2222"
        exports += [export_row(first, None, movement="shoulder_external_rotation", versions=EXTERNAL_ROTATION,
                               external_rotation_deg_value=55.0, external_rotation_deg_status="available"),
                    export_row(second, None, movement="shoulder_external_rotation", versions=EXTERNAL_ROTATION,
                               external_rotation_deg_value=55.0 + diff, external_rotation_deg_status="available")]
        log += [["P1", f"2026-11-{day:02d}", "11:00", "바깥으로 돌리기", "오른팔", 1, first[:8], "예", 120, 0, "정상", ""],
                ["P1", f"2026-11-{day:02d}", "11:05", "외회전", "오른팔", 2, second[:8], "예", 130, 0, "정상", ""]]
    # A missing peak (value withheld by the worker) counts as unavailable, not as a pair.
    exports.append(export_row("g0000000-3333", None, movement="shoulder_external_rotation", versions=EXTERNAL_ROTATION,
                              external_rotation_deg_value="", external_rotation_deg_status="caution"))
    log.append(["P1", "2026-11-11", "11:00", "바깥으로 돌리기", "오른팔", "", "g0000000", "예", 125, 0, "정상", ""])
    labels = tmp_path / write_labels(tmp_path, "A", "A", "e0100000", [(10, "uniform", 0, 28.0)])
    output = evaluate_export(write_export(tmp_path, exports), write_log(tmp_path, log), label_files=[labels])
    group = output["groups"][0]
    assert group["scope"]["movement_id"] == "shoulder_external_rotation" and list(group["metrics"]) == ["external_rotation_deg"]
    repeat = group["metrics"]["external_rotation_deg"]["short_interval_repeat"]
    assert repeat["n"] == 10
    assert repeat["mdc95_candidate"] == pytest.approx(1.96 * float(np.std(differences, ddof=1)))
    assert repeat["mdc95"] is None
    assert group["metrics"]["external_rotation_deg"]["unavailable_video_count"] == 1
    assert any("goniometer" in item for item in output["limitations"])


def test_external_rotation_and_arm_elevation_are_separate_groups(tmp_path):
    exports = [export_row("a1000000-0000", 150.0),
               export_row("e1000000-0000", None, movement="shoulder_external_rotation", versions=EXTERNAL_ROTATION,
                          external_rotation_deg_value=60.0, external_rotation_deg_status="available")]
    log = [["P1", "2026-11-17", "10:00", "옆으로 들기", "오른팔", 1, "a1000000", "예", 120, 0, "정상", ""],
           ["P1", "2026-11-17", "10:10", "바깥으로 돌리기", "오른팔", 1, "e1000000", "예", 120, 0, "정상", ""]]
    output = evaluate_export(write_export(tmp_path, exports), write_log(tmp_path, log))
    metrics = {group["scope"]["movement_id"]: list(group["metrics"]) for group in output["groups"]}
    assert metrics == {"shoulder_abduction": ["arm_elevation_deg", "elbow_angle_deg"], "shoulder_external_rotation": ["external_rotation_deg"]}
