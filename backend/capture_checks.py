"""Authenticated, non-persistent pre-recording JPEG framing checks.

The endpoint accepts a raw JPEG body rather than UploadFile/multipart, because
multipart parsers may spool photos to disk. No request or image is persisted.
"""
from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
import threading
from typing import Annotated, Callable, Literal

import cv2
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
import numpy as np

from analysis.framing import FramingConfig, evaluate_framing
from analysis.front_framing import evaluate_front_framing
from analysis.pose import PoseEstimator
from analysis.setup_models import manifest
from backend.auth import CurrentMember, current_member

router = APIRouter(tags=["capture checks"])
PRIVATE_HEADERS = {"Cache-Control": "private, no-store", "Pragma": "no-cache", "Vary": "Authorization"}


def error(status: int, code: str, *, retry: bool = False) -> HTTPException:
    headers = dict(PRIVATE_HEADERS)
    if retry:
        headers["Retry-After"] = "1"
    return HTTPException(status, {"code": code}, headers=headers)


def jpeg_dimensions(data: bytes) -> tuple[int, int]:
    """Read SOF dimensions before any decompressor allocates a pixel buffer."""
    if not data.startswith(b"\xff\xd8") or not data.endswith(b"\xff\xd9"):
        raise error(415, "invalid_jpeg")
    index = 2
    sof = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
    while index < len(data):
        if data[index] != 0xFF:
            break
        while index < len(data) and data[index] == 0xFF:
            index += 1
        if index >= len(data):
            break
        marker = data[index]
        index += 1
        if marker in (0xDA, 0xD9):
            break
        if marker in (0x01, *range(0xD0, 0xD9)):
            continue
        if index + 2 > len(data):
            break
        length = int.from_bytes(data[index:index + 2], "big")
        if length < 2 or index + length > len(data):
            break
        if marker in sof:
            if length < 8:
                break
            height = int.from_bytes(data[index + 3:index + 5], "big")
            width = int.from_bytes(data[index + 5:index + 7], "big")
            if width and height:
                return width, height
            break
        index += length
    raise error(415, "invalid_jpeg")


def decode_jpeg(data: bytes, config: FramingConfig) -> np.ndarray:
    width, height = jpeg_dimensions(data)
    if width * height > config.max_image_pixels or max(width, height) > config.max_image_edge:
        raise error(413, "image_dimensions_too_large")
    # Default OpenCV decoding applies EXIF orientation, matching processed Expo
    # takePictureAsync JPEGs (skipProcessing:false); the app does not send raw EXIF.
    frame = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if frame is None or frame.ndim != 3 or sorted(frame.shape[:2]) != sorted((height, width)):
        raise error(415, "invalid_jpeg")
    scale = min(1.0, config.inference_image_edge / max(frame.shape[:2]))
    if scale < 1:
        frame = cv2.resize(frame, (round(frame.shape[1] * scale), round(frame.shape[0] * scale)), interpolation=cv2.INTER_AREA)
    return frame


class CaptureCheckService:
    """One admitted job, no waiting queue, and no cross-request person tracking.

    A timed-out native inference cannot be interrupted safely. Its slot remains
    occupied until it really returns, so later calls get retryable 429 rather
    than accumulating work or overlapping model state.
    """
    def __init__(self, config: FramingConfig | None = None,
                 estimator_factory: Callable = PoseEstimator):
        self.config = config or FramingConfig.load()
        self.model_version = manifest()["version"]
        self._estimator_factory = estimator_factory
        self._estimator = None
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="capture-check")
        self._admission = threading.Lock()
        self._closed = False

    def shutdown(self) -> None:
        self._closed = True
        self._executor.shutdown(wait=False, cancel_futures=True)

    def _infer(self, image: bytes, side: str, stage: str, guidance_mode: str = "basic") -> dict:
        try:
            frame = decode_jpeg(image, self.config)
            if self._estimator is None:
                self._estimator = self._estimator_factory()
            estimator = self._estimator
            estimator.reset()
            try:
                keypoints = estimator(frame)
                evaluate = evaluate_front_framing if stage in ("external_rotation", "front_abduction") else evaluate_framing
                return evaluate(keypoints, frame.shape[1], frame.shape[0], side, stage,
                                        self.config, estimator.last_reason, guidance_mode=guidance_mode)
            finally:
                estimator.reset()
        finally:
            self._admission.release()

    async def check(self, image: bytes, side: str, stage: str, guidance_mode: str = "basic") -> dict:
        if self._closed:
            raise error(503, "inference_unavailable", retry=True)
        if not self._admission.acquire(blocking=False):
            raise error(429, "capture_check_busy", retry=True)
        loop = asyncio.get_running_loop()
        try:
            pending = loop.run_in_executor(self._executor, self._infer, image, side, stage, guidance_mode)
        except Exception:
            self._admission.release()
            raise error(503, "inference_unavailable", retry=True) from None
        # Retrieve exceptions even if a disconnected client or deadline abandons
        # the result. Do not log native exception strings or any image contents.
        pending.add_done_callback(lambda result: result.exception() if not result.cancelled() else None)
        try:
            result = await asyncio.wait_for(asyncio.shield(pending), self.config.inference_timeout_seconds)
        except TimeoutError:
            raise error(503, "inference_timeout", retry=True) from None
        except HTTPException:
            raise
        except Exception:
            raise error(503, "inference_unavailable", retry=True) from None
        return {**result, "model_version": self.model_version}


async def read_image(request: Request, maximum: int) -> bytes:
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type != "image/jpeg":
        raise error(415, "jpeg_required")
    raw_length = request.headers.get("content-length")
    if raw_length is not None:
        try:
            size = int(raw_length)
        except ValueError:
            raise error(400, "invalid_content_length") from None
        if size < 0:
            raise error(400, "invalid_content_length")
        if size > maximum:
            raise error(413, "image_too_large")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > maximum:
            raise error(413, "image_too_large")
        data.extend(chunk)
    if not data:
        raise error(415, "invalid_jpeg")
    return bytes(data)


@router.post("/capture-checks", openapi_extra={
    "requestBody": {"required": True, "content": {"image/jpeg": {"schema": {"type": "string", "format": "binary"}}}},
})
async def capture_check(
    request: Request,
    request_id: Annotated[str, Query(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9._:-]+$")],
    side: Literal["left", "right"],
    stage: Literal["down", "raised", "comfortable", "external_rotation", "front_abduction"],
    guidance_mode: Literal["basic", "directional"] = "basic",
    member: CurrentMember = Depends(current_member),
):
    service: CaptureCheckService = request.app.state.capture_check_service
    try:
        image = await asyncio.wait_for(read_image(request, service.config.max_image_bytes), service.config.body_timeout_seconds)
    except TimeoutError:
        raise error(408, "image_upload_timeout", retry=True) from None
    result = await service.check(image, side, stage, guidance_mode)
    return JSONResponse({"request_id": request_id, "side": side, "stage": stage, **result}, headers=PRIVATE_HEADERS)
