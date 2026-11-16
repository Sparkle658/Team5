"""User-run checks for reports. These tests are not run during implementation."""

from __future__ import annotations

import copy
import csv
import io

from backend.reports import _quality_reasons, _representative_image, comparison_key, export_csv, export_pdf
from backend.reports import _date, _pain_input_description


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


def test_current_reports_show_camera_angles_and_archived_reports_keep_original_values(tmp_path, monkeypatch):
    import backend.reports as reports

    archived = sample_session()
    archived["setup"]["reference_mode"] = "aruco_pair"
    archived["analysis"]["result"]["reference_mode"] = "aruco_pair"
    archived["analysis"]["result"]["versions"]["metric"] = "upper-body-2d-v2"
    current = copy.deepcopy(archived)
    current["setup"]["reference_mode"] = "none"
    current["analysis"]["result"]["reference_mode"] = "none"
    metric = copy.deepcopy(archived["analysis"]["result"]["metrics"]["arm_trunk_angle_deg"])
    current["analysis"]["result"]["metrics"] = {"arm_elevation_deg": metric, "elbow_angle_deg": {**metric, "value": 170}}
    assert reports._display_metrics(current) == ("arm_elevation_deg", "elbow_angle_deg")
    assert reports._display_metrics(archived) == ("arm_trunk_angle_deg", "trunk_tilt_deg", "head_trunk_angle_deg")
    rows = list(csv.DictReader(io.StringIO(export_csv([archived, current]).decode("utf-8-sig"))))
    assert rows[0]["arm_trunk_angle_deg_value"] == "125.123"
    assert rows[1]["arm_trunk_angle_deg_value"] == ""
    assert rows[1]["arm_elevation_deg_value"] == "125.123"
    assert rows[1]["elbow_angle_deg_value"] == "170.0"
    paragraphs = []
    original = reports._paragraph
    def capture(value, style):
        paragraphs.append(str(value))
        return original(value, style)
    monkeypatch.setattr(reports, "_paragraph", capture)
    assert export_pdf([current], tmp_path).startswith(b"%PDF-")
    assert not any("표식" in text or "이전 표면 기준축" in text for text in paragraphs)
    assert export_pdf([archived], tmp_path).startswith(b"%PDF-")
    assert any("이전 표면 기준축" in text for text in paragraphs)


def test_other_pain_location_csv_and_pdf_preserve_free_text(tmp_path, monkeypatch):
    import backend.reports as reports

    session = sample_session()
    text = "오른쪽 팔꿈치 <바깥쪽> & 손목\n작업 후 더 아픔"
    session["symptoms"]["other_pain_location"] = text
    session["symptoms"]["other_pain_score"] = 2
    rows = list(csv.DictReader(io.StringIO(export_csv([session]).decode("utf-8-sig"))))
    assert rows[0]["other_pain_location"] == text
    assert rows[0]["other_pain_score"] == "2"
    paragraphs = []
    original = reports._paragraph

    def capture(value, style):
        paragraphs.append(str(value))
        return original(value, style)

    monkeypatch.setattr(reports, "_paragraph", capture)
    assert reports.export_pdf([session], tmp_path).startswith(b"%PDF-")
    assert f"기타 통증 부위: {text} · 통증 2.0점" in paragraphs
    for score_fields, suffix in (({}, ""), ({"other_pain_score": None}, ""), ({"other_pain_score": 0}, " · 통증 0.0점")):
        current = copy.deepcopy(session)
        current["symptoms"].pop("other_pain_score")
        current["symptoms"].update(score_fields)
        paragraphs.clear()
        assert reports.export_pdf([current], tmp_path).startswith(b"%PDF-")
        other_pain = [value for value in paragraphs if value.startswith("기타 통증 부위:")]
        assert other_pain == [f"기타 통증 부위: {text}{suffix}"]
    session["symptoms"]["other_pain_location"] = "=untrusted text"
    rows = list(csv.DictReader(io.StringIO(export_csv([session]).decode("utf-8-sig"))))
    assert rows[0]["other_pain_location"] == "'=untrusted text"
    legacy = list(csv.DictReader(io.StringIO(export_csv([sample_session()]).decode("utf-8-sig"))))
    assert legacy[0]["other_pain_location"] == ""
    assert legacy[0]["other_pain_score"] == ""


def test_arm_tingling_csv_and_pdf_preserve_intensity_and_legacy_presence(tmp_path, monkeypatch):
    import backend.reports as reports

    paragraphs = []
    original = reports._paragraph

    def capture(value, style):
        paragraphs.append(str(value))
        return original(value, style)

    monkeypatch.setattr(reports, "_paragraph", capture)
    records = []
    for index, score in enumerate((0, 6, None)):
        session = sample_session()
        session["id"] = f"tingling-{index}"
        session["symptoms"].update(arm_tingling=True, arm_tingling_score=score)
        records.append(session)
    for presence in (True, False, None):
        session = sample_session()
        session["id"] = f"legacy-tingling-{presence}"
        session["symptoms"]["arm_tingling"] = presence
        records.append(session)
    rows = {row["session_id"]: row for row in csv.DictReader(io.StringIO(export_csv(records).decode("utf-8-sig")))}
    assert rows["tingling-0"]["arm_tingling_score"] == "0"
    assert rows["tingling-1"]["arm_tingling_score"] == "6"
    assert rows["tingling-2"]["arm_tingling_score"] == ""
    for presence, expected in ((True, "true"), (False, "false"), (None, "")):
        row = rows[f"legacy-tingling-{presence}"]
        assert row["arm_tingling"] == expected
        assert row["arm_tingling_score"] == ""
    assert reports.export_pdf(records, tmp_path).startswith(b"%PDF-")
    assert any("팔 저림: 예 · 저림 강도 0.0점 (0–10점)" in text for text in paragraphs)
    assert any("팔 저림: 예 · 저림 강도 6.0점 (0–10점)" in text for text in paragraphs)
    assert any("팔 저림: 예 · 저림 강도 — (0–10점)" in text for text in paragraphs)
    assert sum("저림 강도" in text for text in paragraphs) == 3
    assert "목 통증 동반: 미입력 · 팔 저림: 예" in paragraphs
    assert "목 통증 동반: 미입력 · 팔 저림: 아니오" in paragraphs
    assert "목 통증 동반: 미입력 · 팔 저림: 미입력" in paragraphs


def test_shoulder_presence_report_distinguishes_yes_without_score_and_legacy(tmp_path, monkeypatch):
    import backend.reports as reports

    paragraphs = []
    original = reports._paragraph

    def capture(value, style):
        paragraphs.append(str(value))
        return original(value, style)

    monkeypatch.setattr(reports, "_paragraph", capture)
    records = []
    for index, (presence, score) in enumerate(((True, None), (False, 0), (None, None))):
        session = sample_session()
        session["id"] = f"presence-{index}"
        session["symptoms"].update(shoulder_pain=presence, pain_after=score)
        records.append(session)
    legacy = sample_session()
    records.append(legacy)
    rows = {row["session_id"]: row for row in csv.DictReader(io.StringIO(export_csv(records).decode("utf-8-sig")))}
    assert rows["presence-0"]["shoulder_pain"] == "true"
    assert rows["presence-0"]["pain_after"] == ""
    assert rows["presence-1"]["shoulder_pain"] == "false"
    assert rows["presence-1"]["pain_after"] == "0"
    assert rows["presence-2"]["shoulder_pain"] == rows[legacy["id"]]["shoulder_pain"] == ""
    assert reports.export_pdf(records, tmp_path).startswith(b"%PDF-")
    assert "촬영 후 어깨 통증 여부: 있음 · 정도 미입력" in paragraphs
    assert "촬영 후 어깨 통증 여부: 없음" in paragraphs
    assert "촬영 후 어깨 통증 여부: 모름" in paragraphs
    assert sum(text.startswith("촬영 후 어깨 통증 여부:") for text in paragraphs) == 3


def test_pre_shoulder_presence_csv_and_pdf_do_not_invent_intensity_or_legacy_presence(tmp_path, monkeypatch):
    import backend.reports as reports

    paragraphs = []
    original = reports._paragraph

    def capture(value, style):
        paragraphs.append(str(value))
        return original(value, style)

    monkeypatch.setattr(reports, "_paragraph", capture)
    records = []
    for index, (presence, score) in enumerate(((True, None), (False, 0), (None, None))):
        session = sample_session()
        session["id"] = f"pre-presence-{index}"
        session["symptoms"].update(shoulder_pain_before=presence, pain_before=score,
                                   shoulder_pain=True, pain_after=5)
        records.append(session)
    legacy = sample_session()
    records.append(legacy)
    rows = {row["session_id"]: row for row in csv.DictReader(io.StringIO(export_csv(records).decode("utf-8-sig")))}
    assert rows["pre-presence-0"]["shoulder_pain_before"] == "true"
    assert rows["pre-presence-0"]["pain_before"] == ""
    assert rows["pre-presence-0"]["shoulder_pain"] == "true"
    assert rows["pre-presence-0"]["pain_after"] == "5"
    assert rows["pre-presence-1"]["shoulder_pain_before"] == "false"
    assert rows["pre-presence-1"]["pain_before"] == "0"
    assert rows["pre-presence-2"]["shoulder_pain_before"] == rows[legacy["id"]]["shoulder_pain_before"] == ""
    assert reports.export_pdf(records, tmp_path).startswith(b"%PDF-")
    assert "촬영 전 어깨 통증 여부: 있음 · 정도 미입력" in paragraphs
    assert "촬영 전 어깨 통증 여부: 없음" in paragraphs
    assert "촬영 전 어깨 통증 여부: 모름" in paragraphs
    assert sum(text.startswith("촬영 전 어깨 통증 여부:") for text in paragraphs) == 3


def test_reports_show_calendar_dates_without_inventing_a_recording_time():
    current = sample_session()
    current["captured_at"] = "2026-11-07"
    assert _date(current) == "2026-11-07"
    assert _date(current, short=True) == "11/07"
    legacy = {**current, "captured_at": "2026-11-06T15:01:00Z"}
    assert _date(legacy) == "2026-11-07"
    rows = list(csv.DictReader(io.StringIO(export_csv([current]).decode("utf-8-sig"))))
    assert rows[0]["captured_at"] == "2026-11-07"
    assert _pain_input_description({"pain_before_recorded_at": "2026-11-06T15:01:00Z", "pain_before_source": "before_recording"}, "before") == "촬영 전에 입력 · 입력 날짜 2026-11-07"


def test_csv_preserves_timing_provenance_and_leaves_legacy_values_blank():
    current = sample_session()
    current["symptoms"].update({
        "pain_before_recorded_at": "2026-10-31T09:59:00+09:00", "pain_before_source": "before_recording",
        "pain_after": 0, "pain_after_recorded_at": "2026-10-31T10:01:00+09:00", "pain_after_source": "recalled",
        "pain_phases": ["raising", "top"], "pain_after_duration": "under_1_min",
        "completion_status": "stopped", "stop_reason": "fatigue",
    })
    legacy = sample_session()
    legacy["id"] = "legacy"
    rows = {row["session_id"]: row for row in csv.DictReader(io.StringIO(export_csv([current, legacy]).decode("utf-8-sig")))}
    row = rows["session-1"]
    assert row["pain_after"] == "0"
    assert row["pain_before_source"] == "before_recording"
    assert row["pain_after_source"] == "recalled"
    assert row["pain_before_recorded_at"] == "2026-10-31T09:59:00+09:00"
    assert row["pain_after_recorded_at"] == "2026-10-31T10:01:00+09:00"
    assert row["pain_phases"] == '["raising", "top"]'
    assert row["pain_after_duration"] == "under_1_min"
    assert row["completion_status"] == "stopped"
    assert row["stop_reason"] == "fatigue"
    assert rows["legacy"]["pain_after"] == ""
    assert rows["legacy"]["pain_before_source"] == ""
    assert rows["legacy"]["pain_phases"] == ""


def test_pdf_shows_reported_phases_and_provenance_without_fabricating_legacy(tmp_path, monkeypatch):
    import backend.reports as reports

    paragraphs = []
    original = reports._paragraph

    def record_paragraph(value, style):
        paragraphs.append(str(value))
        return original(value, style)

    monkeypatch.setattr(reports, "_paragraph", record_paragraph)
    current = sample_session()
    current["symptoms"].update({
        "pain_after": 2, "pain_before_source": "before_recording",
        "pain_before_recorded_at": "2026-10-31T09:59:00+09:00",
        "pain_after_source": "recalled", "pain_after_recorded_at": "2026-11-01T09:00:00+09:00",
        "pain_phases": ["raising", "after_movement"], "pain_after_duration": "ongoing",
        "completion_status": "stopped", "stop_reason": "tingling",
    })
    assert reports.export_pdf([current], tmp_path).startswith(b"%PDF-")
    text = "\n".join(paragraphs)
    assert "동작 후 2.0점" in text
    assert "촬영 전에 입력" in text
    assert "당시 상태를 회상해 입력" in text
    assert "입력 날짜 2026-11-01" in text
    assert "2026-11-01T09:00:00+09:00" not in text
    assert "팔을 올릴 때, 동작을 마친 뒤" in text
    assert "입력 시점에도 지속 중" in text
    assert "동작 수행 (사용자 보고): 중단 · 중단 이유: 저림" in text
    paragraphs.clear()
    reports.export_pdf([sample_session()], tmp_path)
    legacy_text = "\n".join(paragraphs)
    assert "입력 방식 미기록" in legacy_text
    assert "통증 발생 단계: 미입력" in legacy_text
    assert "동작 후 —" in legacy_text
    assert "촬영 전에 입력" not in legacy_text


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
