"""Phone tilt from the in-app motion sensor: optional setup fields, reported but not compared."""
import copy
import csv
import io

import pytest
from pydantic import ValidationError

from backend.reports import comparison_key, export_csv
from backend.schemas import AnalysisCreate, CaptureSetup
from tests.test_reports import sample_session

SETUP = {"side": "left", "facing_direction": "left"}


def test_sensor_fields_are_optional_for_gallery_and_old_clients():
    setup = CaptureSetup.model_validate(SETUP)
    assert setup.device_roll_deg is None and setup.device_roll_range_deg is None


def test_sensor_fields_reject_impossible_values():
    for bad in ({"device_roll_deg": -1}, {"device_roll_deg": 91}, {"device_roll_range_deg": -0.1}):
        with pytest.raises(ValidationError):
            CaptureSetup.model_validate({**SETUP, **bad})


def test_retry_hash_ignores_sensor_fields_when_old_client_omitted_them():
    # backend.main imports backend.db; skipped only where neither fcntl nor msvcrt exists.
    request_value = pytest.importorskip("backend.main").request_value
    old = AnalysisCreate.model_validate({"request_id": "a1", "video_id": "v1", "setup": SETUP})
    assert "device_roll_deg" not in request_value(old)["setup"]
    new = AnalysisCreate.model_validate({"request_id": "a1", "video_id": "v1",
                                         "setup": {**SETUP, "device_roll_deg": 1.2, "device_roll_range_deg": 0.4}})
    assert request_value(new)["setup"]["device_roll_deg"] == 1.2


def test_sensor_values_appear_in_csv_but_do_not_split_comparison_groups():
    first = sample_session()
    first["setup"].update(device_roll_deg=0.8, device_roll_range_deg=0.3)
    followup = copy.deepcopy(first)
    followup["setup"].update(device_roll_deg=1.6, device_roll_range_deg=1.1)
    assert comparison_key(first) == comparison_key(followup)
    row = next(csv.DictReader(io.StringIO(export_csv([first]).decode("utf-8-sig"))))
    assert row["device_roll_deg"] == "0.8" and row["device_roll_range_deg"] == "0.3"
