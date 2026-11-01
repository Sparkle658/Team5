"""팀원 A·B가 함께 쓰는 공통 코드.

주의: 이 파일의 함수 이름과 입출력 형식은 두 사람이 모두 의존하므로
수정이 필요하면 GitHub Issue로 먼저 합의한 뒤 바꾼다.

좌표계: 이미지 픽셀 좌표 (x는 오른쪽으로, y는 아래쪽으로 증가)
각도 단위: 도(°)
"""

from __future__ import annotations

import csv
import math
from pathlib import Path
from typing import Any, Literal, Sequence

import numpy as np

Side = Literal["left", "right"]

# COCO 17 관절점 (YOLOv8-pose 출력 순서와 동일)
KEYPOINT_NAMES: list[str] = [
    "nose",            # 0
    "left_eye",        # 1
    "right_eye",       # 2
    "left_ear",        # 3
    "right_ear",       # 4
    "left_shoulder",   # 5
    "right_shoulder",  # 6
    "left_elbow",      # 7
    "right_elbow",     # 8
    "left_wrist",      # 9
    "right_wrist",     # 10
    "left_hip",        # 11
    "right_hip",       # 12
    "left_knee",       # 13
    "right_knee",      # 14
    "left_ankle",      # 15
    "right_ankle",     # 16
]
_NAME_TO_INDEX: dict[str, int] = {name: i for i, name in enumerate(KEYPOINT_NAMES)}


# ---------------------------------------------------------------------------
# 모델 / 관절점 추출
# ---------------------------------------------------------------------------
def load_model(weights: str = "yolov8n-pose.pt") -> Any:
    """YOLOv8-pose 모델을 불러온다.

    가중치 파일이 없으면 ultralytics가 자동으로 내려받는다.

    Args:
        weights: 가중치 파일 경로 또는 이름.

    Returns:
        ultralytics.YOLO 모델 객체.
    """
    from ultralytics import YOLO  # 무거운 import는 필요할 때만

    return YOLO(weights)


def extract_keypoints(model: Any, frame: np.ndarray) -> np.ndarray | None:
    """한 프레임에서 한 사람의 관절점을 추출한다.

    여러 사람이 검출되면 바운딩 박스 면적이 가장 큰 사람을 고른다.

    Args:
        model: load_model()로 불러온 모델.
        frame: BGR 이미지 (H, W, 3).

    Returns:
        shape (17, 3) 배열 = (x, y, conf), 픽셀 좌표. 사람이 없으면 None.
    """
    result = model(frame, verbose=False)[0]
    if result.boxes is None or result.keypoints is None or len(result.boxes) == 0:
        return None

    boxes = result.boxes.xyxy.cpu().numpy()  # (N, 4)
    kps = result.keypoints.data.cpu().numpy()  # (N, 17, 3)
    if kps.ndim != 3 or kps.shape[0] == 0:
        return None

    areas = (boxes[:, 2] - boxes[:, 0]) * (boxes[:, 3] - boxes[:, 1])
    best = int(np.argmax(areas))
    return kps[best].astype(float)


def get_point(kp: np.ndarray, name: str) -> tuple[float, float, float]:
    """관절점 이름으로 (x, y, conf)를 꺼낸다.

    Args:
        kp: extract_keypoints()의 결과 (17, 3).
        name: KEYPOINT_NAMES 중 하나 (예: "left_shoulder").

    Returns:
        (x, y, conf) 튜플.
    """
    x, y, c = kp[_NAME_TO_INDEX[name]]
    return float(x), float(y), float(c)


# ---------------------------------------------------------------------------
# 측면 / 방향 / 검출 판정
# ---------------------------------------------------------------------------
def select_side(kp: np.ndarray) -> Side:
    """측면 촬영에서 카메라 쪽 몸통 면을 고른다.

    어깨·팔꿈치·골반 신뢰도 합이 더 큰 쪽을 선택한다.

    Args:
        kp: 관절점 배열 (17, 3).

    Returns:
        "left" 또는 "right".
    """
    parts = ("shoulder", "elbow", "hip")
    left = sum(get_point(kp, f"left_{p}")[2] for p in parts)
    right = sum(get_point(kp, f"right_{p}")[2] for p in parts)
    return "left" if left >= right else "right"


def facing_direction(kp: np.ndarray, side: Side) -> int:
    """사람이 화면에서 바라보는 방향을 구한다.

    코의 x가 어깨 x보다 크면 +1(오른쪽을 봄), 아니면 -1(왼쪽을 봄).

    Args:
        kp: 관절점 배열 (17, 3).
        side: "left" 또는 "right" (기준 어깨).

    Returns:
        +1 또는 -1.
    """
    nose_x = get_point(kp, "nose")[0]
    shoulder_x = get_point(kp, f"{side}_shoulder")[0]
    return 1 if nose_x > shoulder_x else -1


def is_detected(
    kp: np.ndarray | None,
    side: Side,
    names: Sequence[str] = ("shoulder", "elbow", "hip"),
    thr: float = 0.5,
) -> bool:
    """지정한 쪽의 관절점이 모두 신뢰도 thr 이상으로 검출됐는지 확인한다.

    Args:
        kp: 관절점 배열 (17, 3) 또는 None.
        side: "left" 또는 "right".
        names: 확인할 부위 이름 (side 접두어 없이).
        thr: 신뢰도 기준값.

    Returns:
        모두 검출되면 True.
    """
    if kp is None:
        return False
    return all(get_point(kp, f"{side}_{n}")[2] >= thr for n in names)


# ---------------------------------------------------------------------------
# 각도 계산
# ---------------------------------------------------------------------------
def angle_between(v1: Sequence[float], v2: Sequence[float]) -> float:
    """두 2D 벡터 사이의 각도를 구한다.

    Args:
        v1: 첫 번째 벡터 (dx, dy).
        v2: 두 번째 벡터 (dx, dy).

    Returns:
        0~180도 사이 각도. 길이가 0인 벡터가 있으면 nan.
    """
    a = np.asarray(v1, dtype=float)
    b = np.asarray(v2, dtype=float)
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if na == 0 or nb == 0:
        return float("nan")
    cos = np.clip(np.dot(a, b) / (na * nb), -1.0, 1.0)
    return float(np.degrees(np.arccos(cos)))


def elevation_angle(kp: np.ndarray, side: Side) -> float:
    """어깨 거상(굴곡) 각도를 구한다.

    어깨→팔꿈치 벡터와 어깨→골반 벡터 사이 각도.
    팔을 몸통 옆으로 내리면 약 0도, 앞으로 수평이면 약 90도.

    Args:
        kp: 관절점 배열 (17, 3).
        side: "left" 또는 "right".

    Returns:
        0~180도 각도.
    """
    sx, sy, _ = get_point(kp, f"{side}_shoulder")
    ex, ey, _ = get_point(kp, f"{side}_elbow")
    hx, hy, _ = get_point(kp, f"{side}_hip")
    return angle_between((ex - sx, ey - sy), (hx - sx, hy - sy))


def trunk_tilt(kp: np.ndarray, side: Side) -> float:
    """몸통(등) 기울기를 구한다.

    골반→어깨 선이 수직선과 이루는 각도.
    사람이 바라보는 방향으로 숙이면 +, 뒤로 젖히면 −.
    이미지 y축은 아래로 증가하므로 위쪽 성분은 (hip_y − shoulder_y)로 계산한다.

    Args:
        kp: 관절점 배열 (17, 3).
        side: "left" 또는 "right".

    Returns:
        -180~180도 부호 있는 각도 (몸통 수직 = 0도).
    """
    sx, sy, _ = get_point(kp, f"{side}_shoulder")
    hx, hy, _ = get_point(kp, f"{side}_hip")
    dx = sx - hx          # 오른쪽이 +
    dy_up = hy - sy       # 위쪽이 +
    raw = math.degrees(math.atan2(dx, dy_up))  # 어깨가 오른쪽으로 기울면 +
    return raw * facing_direction(kp, side)


# ---------------------------------------------------------------------------
# 평가 지표
# ---------------------------------------------------------------------------
def mae(pred: Sequence[float], true: Sequence[float]) -> float:
    """평균 절대 오차 (Mean Absolute Error).

    Args:
        pred: 측정(예측)값.
        true: 기준(정답)값.

    Returns:
        mean(|pred − true|).
    """
    p, t = np.asarray(pred, dtype=float), np.asarray(true, dtype=float)
    return float(np.mean(np.abs(p - t)))


def bias(pred: Sequence[float], true: Sequence[float]) -> float:
    """평균 편향 (체계적 오차).

    Args:
        pred: 측정(예측)값.
        true: 기준(정답)값.

    Returns:
        mean(pred − true). +면 과대 측정.
    """
    p, t = np.asarray(pred, dtype=float), np.asarray(true, dtype=float)
    return float(np.mean(p - t))


def mdc(first: Sequence[float], second: Sequence[float]) -> float:
    """최소 탐지 변화량 (Minimal Detectable Change, 95%).

    같은 사람이 같은 조건에서 짧은 간격으로 반복 촬영한 차이로 계산한다.
    날짜 사이 실제 변화는 반복측정 오차의 입력으로 사용하지 않는다.
    반환값을 임상적 호전 기준으로 해석하지 않는다.

    Args:
        first: 1회차 측정값.
        second: 2회차 측정값.

    Returns:
        1.96 × std(first − second, ddof=1).
    """
    d = np.asarray(first, dtype=float) - np.asarray(second, dtype=float)
    return float(1.96 * np.std(d, ddof=1))


# ---------------------------------------------------------------------------
# CSV
# ---------------------------------------------------------------------------
def append_csv(path: str | Path, row: dict[str, Any]) -> None:
    """CSV 파일에 한 줄을 추가한다.

    파일이 없거나 비어 있으면 row의 키로 헤더를 먼저 쓴다.
    엑셀에서 한글이 깨지지 않도록 encoding="utf-8-sig"를 쓴다.
    None 값은 빈 칸으로 저장된다.

    Args:
        path: CSV 파일 경로. 상위 폴더가 없으면 만든다.
        row: {열 이름: 값} 딕셔너리.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    write_header = not path.exists() or path.stat().st_size == 0
    with path.open("a", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=list(row.keys()))
        if write_header:
            writer.writeheader()
        writer.writerow(row)
