"""API admission, privacy and cancellation checks without downloading a model."""
import asyncio
from dataclasses import replace
from concurrent.futures import ThreadPoolExecutor
import threading
import time

import cv2
import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.capture_checks import CaptureCheckService, decode_jpeg, jpeg_dimensions
from backend.main import create_app
from analysis.framing import FramingConfig


class Estimator:
    def __init__(self):
        self.last_reason = None
        self.track = None
        self.calls = 0
        self.resets = 0

    def reset(self):
        self.track = None
        self.last_reason = None
        self.resets += 1

    def __call__(self, frame):
        assert self.track is None
        self.track = "current frame"
        self.calls += 1
        points = np.zeros((17, 3))
        points[[4, 6, 8, 10]] = [[300, 170, .9], [300, 250, .9], [300, 370, .9], [300, 480, .9]]
        return points


@pytest.fixture
def jpeg():
    success, image = cv2.imencode(".jpg", np.zeros((800, 800, 3), dtype=np.uint8))
    assert success
    return image.tobytes()


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path)) as value:
        service = CaptureCheckService(estimator_factory=Estimator)
        value.app.state.capture_check_service.shutdown()
        value.app.state.capture_check_service = service
        registered = value.post("/auth/register", json={
            "email": "capture@example.com", "nickname": "구도 테스트", "password": "capture test password 123",
        })
        assert registered.status_code == 201
        value.headers["Authorization"] = f"Bearer {registered.json()['token']}"
        yield value
        service.shutdown()


def post_image(client, jpeg, **params):
    return client.post("/capture-checks", params={"request_id": "attempt-1:frame-1", "side": "right", "stage": "down", **params},
                       content=jpeg, headers={"Content-Type": "image/jpeg"})


def test_authenticated_jpeg_response_and_no_photo_storage(client, jpeg):
    directory = client.app.state.data_dir
    before = sorted(str(path.relative_to(directory)) for path in directory.rglob("*"))
    response = post_image(client, jpeg)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["request_id"] == "attempt-1:frame-1"
    assert body["stage"] == "down" and body["side"] == "right"
    assert body["status"] == "ready" and body["guidance_code"] == "ready"
    assert body["model_version"] == "rtmpose-l-body7-384-v1"
    assert body["framing_version"] == "flexion-framing-v3"
    assert "no-store" in response.headers["Cache-Control"]
    assert "Authorization" in response.headers["Vary"]
    assert sorted(str(path.relative_to(directory)) for path in directory.rglob("*")) == before
    assert client.get("/sessions").json()["total"] == 0
    client.headers.pop("Authorization")
    denied = post_image(client, jpeg)
    assert denied.status_code == 401
    assert "no-store" in denied.headers["Cache-Control"]


def test_each_request_resets_person_tracking(client, jpeg):
    assert post_image(client, jpeg).status_code == 200
    assert post_image(client, jpeg, request_id="second-attempt").status_code == 200
    estimator = client.app.state.capture_check_service._estimator
    assert estimator.calls == 2 and estimator.resets == 4
    assert estimator.track is None


def test_comfortable_stage_accepts_resting_arm_without_raising(client, jpeg):
    response = post_image(client, jpeg, stage="comfortable")
    assert response.status_code == 200
    assert response.json()["stage"] == "comfortable"
    assert response.json()["status"] == "ready"
    assert response.json()["measurements"]["arm_elevation_deg"] == 0


@pytest.mark.parametrize("params", [{"side": "both"}, {"stage": "recording"}, {"request_id": ""}, {"request_id": "a" * 81}, {"guidance_mode": "unknown"}])
def test_invalid_metadata(client, jpeg, params):
    assert post_image(client, jpeg, **params).status_code == 422


def test_size_and_format_limits(client, jpeg):
    assert client.post("/capture-checks?request_id=a&side=right&stage=down", content=jpeg).status_code == 415
    assert post_image(client, b"not a photo").status_code == 415
    assert post_image(client, b"x" * (2 * 1024 * 1024 + 1)).status_code == 413
    assert post_image(client, jpeg[:-2]).status_code == 415
    config = FramingConfig.load()
    with pytest.raises(HTTPException) as failure:
        decode_jpeg(jpeg, replace(config, max_image_pixels=500))
    assert failure.value.status_code == 413
    assert client.app.state.capture_check_service._estimator is None


def test_jpeg_dimensions_and_resize(jpeg):
    assert jpeg_dimensions(jpeg) == (800, 800)
    assert decode_jpeg(jpeg, replace(FramingConfig.load(), inference_image_edge=400)).shape == (400, 400, 3)


def test_busy_rejects_without_queue_and_regular_api_remains_responsive(client, jpeg):
    started, finish = threading.Event(), threading.Event()

    class SlowEstimator(Estimator):
        def __call__(self, frame):
            started.set()
            assert finish.wait(5)
            return super().__call__(frame)

    service = client.app.state.capture_check_service
    service._estimator_factory = SlowEstimator
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(post_image, client, jpeg)
        assert started.wait(2)
        try:
            begin = time.monotonic()
            assert client.get("/health").status_code == 200
            busy = post_image(client, jpeg, request_id="second")
            assert busy.status_code == 429
            assert busy.json()["detail"]["code"] == "capture_check_busy"
            assert busy.headers["Retry-After"] == "1"
            assert time.monotonic() - begin < 1
        finally:
            finish.set()
        assert pending.result(timeout=2).status_code == 200
    assert service._estimator.calls == 1


def test_timeout_keeps_admission_closed_until_real_inference_ends(jpeg):
    started, finish = threading.Event(), threading.Event()

    class SlowEstimator(Estimator):
        def __call__(self, frame):
            started.set()
            assert finish.wait(3)
            return super().__call__(frame)

    service = CaptureCheckService(replace(FramingConfig.load(), inference_timeout_seconds=.04), SlowEstimator)

    async def scenario():
        try:
            with pytest.raises(HTTPException) as timeout:
                await service.check(jpeg, "right", "down")
            assert started.is_set()
            assert timeout.value.status_code == 503
            assert timeout.value.detail["code"] == "inference_timeout"
            with pytest.raises(HTTPException) as busy:
                await service.check(jpeg, "right", "down")
            assert busy.value.status_code == 429
        finally:
            finish.set()
        for _ in range(100):
            if not service._admission.locked():
                break
            await asyncio.sleep(.005)
        assert not service._admission.locked()
        assert (await service.check(jpeg, "right", "down"))["status"] == "ready"

    try:
        asyncio.run(scenario())
    finally:
        finish.set()
        service.shutdown()


def test_model_error_is_unavailable_not_ready(client, jpeg):
    def unavailable():
        raise RuntimeError("private native exception details")

    service = client.app.state.capture_check_service
    service._estimator_factory = unavailable
    response = post_image(client, jpeg)
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "inference_unavailable"
    assert "private native" not in response.text
    assert not service._admission.locked()


def test_cancelled_client_cannot_release_active_inference_slot(jpeg):
    started, finish = threading.Event(), threading.Event()

    class SlowEstimator(Estimator):
        def __call__(self, frame):
            started.set()
            assert finish.wait(3)
            return super().__call__(frame)

    service = CaptureCheckService(estimator_factory=SlowEstimator)

    async def scenario():
        pending = asyncio.create_task(service.check(jpeg, "right", "down"))
        try:
            for _ in range(100):
                if started.is_set():
                    break
                await asyncio.sleep(.005)
            assert started.is_set()
            pending.cancel()
            with pytest.raises(asyncio.CancelledError):
                await pending
            with pytest.raises(HTTPException) as busy:
                await service.check(jpeg, "right", "down")
            assert busy.value.status_code == 429
        finally:
            finish.set()
        for _ in range(100):
            if not service._admission.locked():
                break
            await asyncio.sleep(.005)
        assert service._estimator.track is None
        assert (await service.check(jpeg, "right", "down"))["status"] == "ready"

    try:
        asyncio.run(scenario())
    finally:
        finish.set()
        service.shutdown()


def test_directional_mode_is_opt_in_and_reports_a_single_action(client, jpeg):
    before = post_image(client, jpeg, stage="comfortable").json()
    response = post_image(client, jpeg, stage="comfortable", guidance_mode="directional")
    assert response.status_code == 200, response.text
    body = response.json()
    assert before["guidance_code"] == "ready" and before["guidance_mode"] == "basic"
    assert body["guidance_mode"] == "directional"
    assert body["guidance_code"] == "move_screen_right"
    assert body["status"] == "adjust"
    assert body["clipped_edges"] == []
    assert body["framing_issue"] == "off_center"
    assert body["model_version"] == before["model_version"]
    # Directional policy is per request, never persistent across captures/users.
    assert post_image(client, jpeg, stage="comfortable").json()["guidance_code"] == "ready"


@pytest.mark.parametrize('stage', ['external_rotation', 'front_abduction'])
def test_front_stage_uses_both_arms_not_side_flexion_approval(client, jpeg, stage):
    # Existing fake estimator exposes only one side; flexion readiness must not leak.
    response = post_image(client, jpeg, stage=stage, guidance_mode='directional')
    assert response.status_code == 200
    body = response.json()
    assert body['stage'] == stage
    assert body['framing_version'] == 'front-framing-v1'
    assert body['guidance_code'] == 'landmarks_uncertain'
