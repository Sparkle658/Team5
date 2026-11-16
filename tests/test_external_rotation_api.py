"""External rotation acquisition, API provenance, pain linkage and export semantics."""
import copy
import csv
import io

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from analysis.metrics import summarize
from backend import db
from backend.main import create_app, request_value
from backend.reports import comparison_key, export_csv, export_pdf, _baseline_description, _pain_onset_description, _representative_image
from backend.schemas import AnalysisCreate, AnalysisResultResponse, CaptureSetup, PainOnsetObservation
from backend.settings import movement_catalog

ER = "shoulder_external_rotation"
PROTOCOL = "upper-body-front-external-rotation-v1"
SETUP = {"movement_id": ER, "side": "right", "facing_direction": "right", "reference_mode": "none",
         "camera_facing": "front", "video_mirrored": False, "external_rotation_setup_confirmed": True}


def result():
    value = summarize([], 8)
    value["versions"].update(protocol=PROTOCOL, metric="external-rotation-2d-v1", quality="external-rotation-pilot-v1")
    value["movement_id"] = ER
    value["metrics"]["external_rotation_deg"] = {
        "value": 58.2, "baseline": -4.0, "change": None, "unit": "deg",
        "reference": "contralateral_forearm_projection", "quality": {
            "status": "caution", "valid_duration_ratio": .9, "valid_rep_count": 3,
            "longest_missing_seconds": .1, "baseline_valid": True,
            "reasons": [], "validation_status": "unvalidated",
        },
    }
    value["research_reference"] = {"threshold_deg": 59.1, "comparator": "lt", "purpose": "literature_candidate",
        "validation_status": "unvalidated", "diagnostic_classification": None, "threshold_comparison": "below",
        "doi": "10.1371/journal.pone.0129398"}
    value["repetition_reference"] = "external_rotation_deg"
    return value


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path, start_notifications=False)) as value:
        member = value.post("/auth/register", json={"email": "external-rotation@example.com", "nickname": "외회전",
                                                    "password": "external rotation password"})
        assert member.status_code == 201
        value.headers["Authorization"] = f"Bearer {member.json()['token']}"
        yield value


def seed_video(client):
    owner = client.get("/auth/me").json()["id"]
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("INSERT INTO videos (id,request_id,request_hash,metadata,created_at,owner_user_id) VALUES (?,?,?,?,?,?)",
                           ("video-er", "upload-er", "hash", db.encode({"original_filename": "외회전.mp4", "original_file": "original.mp4",
                            "duration_seconds": 20, "width": 1080, "height": 1920, "rotation": 0, "size_bytes": 100,
                            "pain_timeline_verified": True}), db.now(), owner))
    return "video-er"


def saved_record(client, analysis_result=None):
    video_id = seed_video(client)
    response = client.post("/analyses", json={"request_id": "analyse-er", "video_id": video_id, "setup": SETUP})
    assert response.status_code == 202, response.text
    analysis_id = response.json()["id"]
    with db.transaction(client.app.state.data_dir) as connection:
        connection.execute("UPDATE analyses SET status='completed',progress=1,result=? WHERE id=?", (db.encode(result() if analysis_result is None else analysis_result), analysis_id))
    output = client.app.state.data_dir / "analyses" / analysis_id
    output.mkdir(parents=True)
    (output / "frames.csv").write_text("frame,time_s,external_rotation_deg_raw,external_rotation_deg_smooth,external_rotation_deg_reasons,arm_elevation_deg_raw\n"
                                       "0,0,-4,-3,,120\n1,0.1,60,58,forearm_ratio_out_of_range,120\n"
                                       "2,1,58.2,58,,120\n3,2,91,90,,120\n", encoding="utf-8")
    payload = {"request_id": "save-er", "captured_at": "2026-11-15", "movement_id": ER, "setup": SETUP,
               "video_id": video_id, "analysis_id": analysis_id,
               "symptoms": {"pain_onset": {"video_id": video_id, "time_s": 0, "source": "video_review",
                                            "reported_at": "2026-11-15T08:00:00Z"}}}
    saved = client.post("/sessions", json=payload)
    assert saved.status_code == 201, saved.text
    assert client.post("/sessions", json=payload).json()["id"] == saved.json()["id"]
    return saved.json()


def test_catalog_replaces_unsupported_movement_and_validates_er_setup():
    catalog = movement_catalog()["movements"]
    assert not any(item["id"] == "neck_rotation" for item in catalog)
    assert next(item for item in catalog if item["id"] == ER)["protocol_version"] == PROTOCOL
    assert CaptureSetup.model_validate(SETUP).camera_facing == "front"
    assert CaptureSetup.model_validate({**SETUP, "capture_protocol": PROTOCOL}).capture_protocol == PROTOCOL
    for change in ({"reference_mode": "aruco_pair"}, {"capture_protocol": "upper-body-side-comfort-v1"},
                   {"video_mirrored": "false"}, {"external_rotation_setup_confirmed": "yes"}):
        with pytest.raises(ValidationError):
            CaptureSetup.model_validate({**SETUP, **change})


def test_legacy_retry_hash_does_not_gain_acquisition_metadata():
    old = AnalysisCreate.model_validate({"request_id": "a", "video_id": "v", "setup": {"side": "right", "facing_direction": "left"}})
    setup = request_value(old)["setup"]
    assert not {"camera_facing", "video_mirrored", "external_rotation_setup_confirmed"}.intersection(setup)
    new = AnalysisCreate.model_validate({"request_id": "b", "video_id": "v", "setup": SETUP})
    assert request_value(new)["setup"]["video_mirrored"] is False


def test_external_rotation_response_preserves_measurement_and_research_reference():
    source = result()
    assert AnalysisResultResponse.model_validate(source).model_dump(exclude_unset=True) == source
    for angle, reference in ((-1, "camera_vertical"), (91, "external_rotation_2d")):
        with pytest.raises(ValidationError):
            PainOnsetObservation(analysis_id="a", time_s=0, frame_time_s=0, angle_deg=angle,
                                 angle_reference=reference, status="available")


def test_er_api_roundtrip_links_signed_external_rotation_not_elevation(client):
    record = saved_record(client)
    assert record["protocol_version"] == PROTOCOL
    assert record["analysis"]["result"]["research_reference"]["diagnostic_classification"] is None
    evidence = record["pain_onset_observation"]
    assert evidence["angle_deg"] == -4
    assert evidence["angle_reference"] == "external_rotation_2d"
    route = f"/analyses/{record['analysis_id']}/angle-at"
    assert client.get(route, params={"time_s": 1}).json()["angle_deg"] == 58.2
    for time_s in (.1, .55, 2):
        response = client.get(route, params={"time_s": time_s})
        assert response.status_code == 200
        assert response.json()["angle_deg"] is None
        assert response.json()["angle_reference"] == "external_rotation_2d"
    restored = client.get(f"/sessions/{record['id']}").json()
    assert restored["setup"]["external_rotation_setup_confirmed"] is True


@pytest.mark.parametrize("version", ["v2", "v3", "v4"])
def test_withheld_representative_survives_save_read_and_export(client, version):
    from analysis.external_rotation import summarize as summarize_er
    source = summarize_er([], 8.)
    source["versions"].update(metric=f"external-rotation-2d-{version}", quality=f"external-rotation-pilot-{version}")
    source["metrics"]["external_rotation_deg"]["quality"]["reasons"].append("external_rotation_unrepresentative_repetitions")
    source["observed_motion"]["max_angle_deg"] = 75.
    record = saved_record(client, source)
    restored = client.get(f"/sessions/{record['id']}")
    assert restored.status_code == 200
    assert restored.json()["analysis"]["result"] == source
    assert source["versions"]["metric"] == f"external-rotation-2d-{version}"
    assert record["pain_onset_observation"]["angle_reference"] == "external_rotation_2d"
    assert client.get(f"/analyses/{record['analysis_id']}/angle-at", params={"time_s": 0}).json()["angle_deg"] == -4
    row = list(csv.DictReader(io.StringIO(export_csv([record]).decode("utf-8-sig"))))[0]
    assert row["external_rotation_deg_value"] == ""
    assert export_pdf([record], client.app.state.data_dir).startswith(b"%PDF-")
    old = copy.deepcopy(record)
    old["analysis"]["result"]["versions"].update(metric="external-rotation-2d-v1", quality="external-rotation-pilot-v1")
    assert comparison_key(old) != comparison_key(record)


@pytest.mark.parametrize("version", ["v1", "v2", "v3", "v4"])
def test_version_only_er_results_keep_pain_angle_and_report_semantics(version):
    from backend.pain_events import _angle_reference
    from backend.reports import _display_metrics, _metric_label
    source = {"versions": {"metric": f"external-rotation-2d-{version}"},
              "metrics": {"external_rotation_deg": {"value": 50}}}
    record = {"analysis": {"result": source}}
    assert _angle_reference({"result": source}) == "external_rotation_2d"
    assert _angle_reference({"result": db.encode(source)}) == "external_rotation_2d"
    assert _display_metrics(record) == ("external_rotation_deg",)
    label = _metric_label(record, "external_rotation_deg")
    assert ("관측 최대각" in label) is (version == "v4")


@pytest.mark.parametrize("peak_measurable", [True, False])
def test_v4_supported_peaks_and_missing_angle_caution_survive_save_read_export(client, peak_measurable):
    source = result()
    source["versions"].update(metric="external-rotation-2d-v4", quality="external-rotation-pilot-v4")
    source["attempts"] = []
    for number, angle in enumerate((40., 50., 60.), start=1):
        supported = peak_measurable or number != 1
        source["attempts"].append({"attempt_no": number, "status": "completed", "reason": None,
            "start_time_s": (number - 1) * 4., "end_time_s": number * 4.,
            "peak_time_s": number * 4. - 2., "peak_angle_deg": angle,
            "peak_measurable": supported, "observed_peak_angle_deg": angle + 5.,
            "observed_peak_frame": number * 40 - 22, "observed_peak_time_s": number * 4. - 2.2,
            "baseline_angle_deg": 0., "excursion_deg": angle,
            "peak_support": {"method": "continuous_valid_angle_window", "minimum_window_seconds": .15,
                             "sample_window_seconds": .2 if supported else .1, "phase_peak_observed": supported},
            "quality_warnings": ["external_rotation_angle_samples_missing"]
                + ([] if supported else ["external_rotation_peak_not_measurable"])})
    source["repetitions"] = [{**attempt, "rep_no": attempt["attempt_no"], "metrics": {
        "external_rotation_deg": {"value": attempt["peak_angle_deg"] if attempt["peak_measurable"] else None,
                                  "valid": attempt["peak_measurable"]}}} for attempt in source["attempts"]]
    source["observed_motion"] = {"max_angle_deg": 65., "tracked_ratio": .9, "completed_count": 3,
        "measured_count": 3 if peak_measurable else 2, "partial_count": 0, "excluded_count": 0,
        "reference": "contralateral_forearm_projection"}
    metric = source["metrics"]["external_rotation_deg"]
    metric["value"] = 50. if peak_measurable else None
    metric["quality"].update(status="caution" if peak_measurable else "unavailable",
        valid_rep_count=3 if peak_measurable else 2, reasons=["external_rotation_angle_samples_missing"]
            + ([] if peak_measurable else ["external_rotation_peak_not_measurable"]))
    source["research_reference"]["threshold_comparison"] = "unavailable"
    assert AnalysisResultResponse.model_validate(source).model_dump(exclude_unset=True) == source
    record = saved_record(client, source)
    restored = client.get(f"/sessions/{record['id']}")
    assert restored.status_code == 200
    assert restored.json()["analysis"]["result"] == source
    assert record["pain_onset_observation"]["angle_reference"] == "external_rotation_2d"
    assert record["pain_onset_observation"]["angle_deg"] == -4
    row = list(csv.DictReader(io.StringIO(export_csv([record]).decode("utf-8-sig"))))[0]
    assert row["external_rotation_deg_value"] == ("50.0" if peak_measurable else "")
    assert export_pdf([record], client.app.state.data_dir).startswith(b"%PDF-")
    for version in ("v1", "v2", "v3"):
        older = copy.deepcopy(record)
        older["analysis"]["result"]["versions"].update(metric=f"external-rotation-2d-{version}", quality=f"external-rotation-pilot-{version}")
        assert comparison_key(older) != comparison_key(record)


def test_worker_preserves_er_metric_and_research_reference(client, monkeypatch):
    from backend.worker import claim, process_job
    video_id = seed_video(client)
    queued = client.post("/analyses", json={"request_id": "worker-er", "video_id": video_id,
                         "setup": {**SETUP, "capture_protocol": PROTOCOL}})
    assert queued.status_code == 202
    arguments = {}
    def analyze(source, output, **kwargs):
        arguments.update(kwargs)
        return result()
    monkeypatch.setattr("analysis.pipeline.analyze_video", analyze)
    process_job(client.app.state.data_dir, claim(client.app.state.data_dir), object())
    completed = client.get(f"/analyses/{queued.json()['id']}").json()
    assert completed["status"] == "completed"
    assert arguments["movement_id"] == ER and arguments["capture_protocol"] == PROTOCOL
    assert completed["result"]["metrics"]["external_rotation_deg"]["value"] == 58.2
    assert completed["result"]["research_reference"]["validation_status"] == "unvalidated"


def test_er_export_keeps_reference_and_only_displays_er_metrics(client, monkeypatch):
    import backend.reports as reports
    record = saved_record(client)
    record["symptoms"]["pain_phases"] = ["raising", "top", "lowering"]
    row = list(csv.DictReader(io.StringIO(export_csv([record]).decode("utf-8-sig"))))[0]
    assert row["external_rotation_deg_value"] == "58.2"
    assert row["external_rotation_deg_baseline"] == "-4.0"
    assert row["pain_onset_angle_reference"] == "external_rotation_2d"
    assert row["video_mirrored"] == "false"
    assert '"diagnostic_classification": null' in row["research_reference"]
    assert "임의로 0°로 보정하지" in _baseline_description(record)
    assert "외회전 2D 추정" in _pain_onset_description(record)
    chart_names, paragraphs = [], []
    original_chart, original_paragraph = reports._chart, reports._paragraph
    def capture_chart(records, name, width, font):
        chart_names.append(name)
        return original_chart(records, name, width, font)
    def capture_paragraph(value, style):
        paragraphs.append(str(value))
        return original_paragraph(value, style)
    monkeypatch.setattr(reports, "_chart", capture_chart)
    monkeypatch.setattr(reports, "_paragraph", capture_paragraph)
    assert export_pdf([record], client.app.state.data_dir).startswith(b"%PDF-")
    assert chart_names == ["external_rotation_deg", "pain_during"]
    assert any("최대각의 산술평균" in line for line in paragraphs)
    assert any("59.1°" in line and "미만" in line and "검증 전" in line for line in paragraphs)
    assert not any("대표값은 유효 반복의 중앙값" in line for line in paragraphs)
    assert "통증 발생 단계: 바깥으로 돌릴 때, 가장 바깥 지점에서, 시작 위치로 돌아올 때" in paragraphs


def test_er_partial_peak_image_is_not_described_as_completed_repetition(tmp_path):
    output = tmp_path / "analyses" / "er-analysis"
    output.mkdir(parents=True)
    image = output / "representative.jpg"
    image.write_bytes(b"image")
    record = {"movement_id": ER, "analysis_id": "er-analysis",
              "analysis": {"status": "completed", "result": {"representative_peak_frame": 12,
                           "representative_is_completed_rep_peak": False}}}
    assert _representative_image(tmp_path, record) == (image, "분석 대표 프레임 · 관찰된 외회전 최고점 · 완료 반복 없음 (프레임 12)")
    record["analysis"]["result"]["representative_is_completed_rep_peak"] = True
    assert "완료 외회전 반복의 최고점" in _representative_image(tmp_path, record)[1]


def test_er_comparison_includes_camera_and_manual_confirmation():
    first = {"participant_id": "p", "movement_id": ER, "protocol_version": PROTOCOL, "setup": SETUP}
    for field, replacement in (("camera_facing", "back"), ("video_mirrored", True), ("external_rotation_setup_confirmed", False)):
        other = copy.deepcopy(first)
        other["setup"][field] = replacement
        assert comparison_key(first) != comparison_key(other)
    legacy = {"participant_id": "p", "movement_id": "shoulder_flexion", "setup": {"side": "right"}}
    with_optional = copy.deepcopy(legacy)
    with_optional["setup"].update(video_mirrored=False, external_rotation_setup_confirmed=False)
    assert comparison_key(legacy) == comparison_key(with_optional)
