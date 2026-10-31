"""User-run checks for reports. These tests are not run during implementation."""

from __future__ import annotations

import copy
import csv
import io

from backend.reports import _quality_reasons, _representative_image, comparison_key, export_csv, export_pdf


def sample_session() -> dict:
    quality = {
        "status": "available", "valid_duration_ratio": .94, "valid_rep_count": 4,
        "longest_missing_seconds": .1, "baseline_valid": True,
        "validation_status": "unvalidated", "reasons": [],
    }
    return {
        "id": "session-1", "participant_id": "P1", "captured_at": "2026-10-31T10:00:00+09:00",
        "movement_id": "shoulder_flexion", "video_id": None, "analysis_id": "analysis-1",
        "setup": {
            "side": "right", "facing_direction": "left", "lens_height_cm": 140,
            "distance_cm": 200, "tripod_used": True, "level_confirmed": True,
            "side_view_confirmed": True, "lighting": "실내 밝음", "clothing": "반팔", "notes": "",
        },
        "symptoms": {
            "pain_before": 0, "pain_during": 3, "pain_regions": ["오른쪽 어깨"],
            "group_pain": {"shoulder": 3}, "notes": "일반 메모", "treatments": [],
        },
        "analysis": {
            "id": "analysis-1", "status": "completed", "result": {
                "versions": {"model": "rtmpose-l", "metric": "v1", "quality": "v1", "protocol": "side-v1"},
                "metrics": {
                    "arm_trunk_angle_deg": {"value": 125.123, "baseline": 2, "change": None, "unit": "deg", "quality": quality},
                    "trunk_tilt_deg": {"value": -4.5, "baseline": 1, "change": -5.5, "unit": "deg", "quality": quality},
                    "head_trunk_angle_deg": {
                        "value": None, "baseline": 20, "change": None, "unit": "deg",
                        "quality": {**quality, "status": "unavailable", "valid_rep_count": 0, "reasons": ["귀 가림"]},
                    },
                },
            },
        },
    }


def test_comparison_ignores_notes_and_pain_but_not_conditions_or_versions():
    first = sample_session()
    followup = copy.deepcopy(first)
    followup["id"] = "session-2"
    followup["symptoms"]["notes"] = "메모 변경"
    followup["symptoms"]["pain_during"] = 8
    followup["setup"]["notes"] = "사용자 자유 메모"
    followup["setup"]["lens_height_cm"] = 140.0
    assert comparison_key(first) == comparison_key(followup)
    followup["setup"]["side"] = "left"
    assert comparison_key(first) != comparison_key(followup)
    followup["setup"]["side"] = "right"
    followup["analysis"]["result"]["versions"]["metric"] = "v2"
    assert comparison_key(first) != comparison_key(followup)


def test_csv_preserves_missing_zero_and_negative_measurements_and_escapes_text():
    session = sample_session()
    session["symptoms"]["notes"] = '  =HYPERLINK("https://example.invalid", "text")'
    payload = export_csv([session])
    assert payload.startswith(b"\xef\xbb\xbf")
    rows = list(csv.DictReader(io.StringIO(payload.decode("utf-8-sig"))))
    assert len(rows) == 1
    row = rows[0]
    assert row["pain_before"] == "0"
    assert row["arm_trunk_angle_deg_value"] == "125.123"
    assert row["trunk_tilt_deg_value"] == "-4.5"
    assert row["head_trunk_angle_deg_value"] == ""
    assert row["head_trunk_angle_deg_change"] == ""
    assert row["notes"].startswith("'  =")
    assert "오른쪽 어깨" in row["pain_regions"]


def test_failed_analysis_does_not_drop_symptom_record():
    session = sample_session()
    session["analysis"] = {"id": "analysis-1", "status": "failed", "error": "모델 파일 없음", "result": None}
    rows = list(csv.DictReader(io.StringIO(export_csv([session]).decode("utf-8-sig"))))
    assert rows[0]["analysis_status"] == "failed"
    assert rows[0]["pain_during"] == "3"
    assert rows[0]["arm_trunk_angle_deg_value"] == ""


def test_unanalyzed_sessions_keep_protocol_versions_separate():
    first = sample_session()
    first["analysis"] = None
    first["protocol_version"] = "side-v1"
    second = copy.deepcopy(first)
    second["protocol_version"] = "side-v2"
    assert comparison_key(first) != comparison_key(second)


def test_report_prefers_analysis_peak_image_and_labels_fallback(tmp_path):
    session = sample_session()
    session["video_id"] = "video-1"
    session["analysis"]["result"]["representative_peak_frame"] = 42
    video_dir = tmp_path / "videos" / "video-1"
    analysis_dir = tmp_path / "analyses" / "analysis-1"
    video_dir.mkdir(parents=True)
    analysis_dir.mkdir(parents=True)
    thumbnail = video_dir / "thumbnail.jpg"
    representative = analysis_dir / "representative.jpg"
    thumbnail.write_bytes(b"placeholder")
    representative.write_bytes(b"placeholder")
    chosen, caption = _representative_image(tmp_path, session)
    assert chosen == representative
    assert "프레임 42" in caption
    representative.unlink()
    chosen, caption = _representative_image(tmp_path, session)
    assert chosen == thumbnail
    assert "시작" in caption
    assert "아닙니다" in caption


def test_pdf_quality_reasons_explain_landmark_and_repetition_limits():
    explanation = _quality_reasons(["ear_missing_or_occluded", "fewer_than_three_repetitions"])
    assert "귀" in explanation
    assert "가려졌거나" in explanation
    assert "3회 미만" in explanation


def test_pdf_handles_korean_missing_data_and_untrusted_text(tmp_path):
    session = sample_session()
    session["symptoms"]["notes"] = "메모 <b>그대로 표시</b> & 손상 없이\n둘째 줄"
    session["video_id"] = "../../outside"
    payload = export_pdf([session], tmp_path)
    assert payload.startswith(b"%PDF-")
    assert payload.rstrip().endswith(b"%%EOF")


def test_empty_report_has_csv_header_and_valid_pdf(tmp_path):
    assert "session_id" in export_csv([]).decode("utf-8-sig")
    assert export_pdf([], tmp_path).startswith(b"%PDF-")
