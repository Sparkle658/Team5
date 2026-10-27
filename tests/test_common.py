"""common.py 단위 테스트 (가짜 좌표 사용, 모델/영상 불필요)."""

import csv

import numpy as np
import pytest

from analysis.common import (
    KEYPOINT_NAMES,
    angle_between,
    append_csv,
    bias,
    elevation_angle,
    facing_direction,
    mae,
    mdc,
    select_side,
    trunk_tilt,
)


def make_kp(points: dict[str, tuple[float, float]], conf: float = 0.9) -> np.ndarray:
    """이름 → (x, y) 딕셔너리로 (17, 3) 가짜 관절점 배열을 만든다. 나머지는 conf=0."""
    kp = np.zeros((17, 3))
    for name, (x, y) in points.items():
        kp[KEYPOINT_NAMES.index(name)] = (x, y, conf)
    return kp


def right_facing(shoulder=(100, 100), hip=(100, 200), elbow=(100, 160)) -> np.ndarray:
    """오른쪽을 바라보는 사람 (코가 어깨보다 오른쪽)."""
    return make_kp({
        "nose": (shoulder[0] + 30, shoulder[1] - 40),
        "right_shoulder": shoulder, "right_elbow": elbow, "right_hip": hip,
    })


# --- angle_between ---------------------------------------------------------
def test_angle_between_right_angle():
    assert angle_between((1, 0), (0, 1)) == pytest.approx(90.0)


def test_angle_between_same_direction():
    assert angle_between((2, 3), (4, 6)) == pytest.approx(0.0, abs=1e-6)


def test_angle_between_opposite():
    assert angle_between((1, 0), (-1, 0)) == pytest.approx(180.0)


# --- elevation_angle -------------------------------------------------------
def test_elevation_arm_down_is_zero():
    kp = right_facing(elbow=(100, 160))
    assert elevation_angle(kp, "right") == pytest.approx(0.0, abs=1e-6)


def test_elevation_arm_horizontal_is_90():
    kp = right_facing(elbow=(160, 100))
    assert elevation_angle(kp, "right") == pytest.approx(90.0)


def test_elevation_arm_overhead_is_180():
    kp = right_facing(elbow=(100, 40))
    assert elevation_angle(kp, "right") == pytest.approx(180.0)


# --- trunk_tilt ------------------------------------------------------------
def test_trunk_vertical_is_zero():
    kp = right_facing(shoulder=(100, 100), hip=(100, 200))
    assert trunk_tilt(kp, "right") == pytest.approx(0.0, abs=1e-6)


def test_trunk_forward_lean_positive_facing_right():
    kp = right_facing(shoulder=(130, 100), hip=(100, 200))  # 어깨가 바라보는 쪽(+x)으로
    assert facing_direction(kp, "right") == 1
    assert trunk_tilt(kp, "right") > 0
    assert trunk_tilt(kp, "right") == pytest.approx(np.degrees(np.arctan2(30, 100)))


def test_trunk_backward_lean_negative_facing_right():
    kp = right_facing(shoulder=(70, 100), hip=(100, 200))
    assert trunk_tilt(kp, "right") < 0


def test_trunk_forward_lean_positive_facing_left():
    # 왼쪽을 바라보는 사람: 코가 어깨보다 왼쪽, 어깨가 -x 쪽으로 숙임
    kp = make_kp({"nose": (40, 60), "left_shoulder": (70, 100), "left_hip": (100, 200)})
    assert facing_direction(kp, "left") == -1
    assert trunk_tilt(kp, "left") > 0


def test_trunk_backward_lean_negative_facing_left():
    kp = make_kp({"nose": (100, 60), "left_shoulder": (130, 100), "left_hip": (100, 200)})
    assert facing_direction(kp, "left") == -1
    assert trunk_tilt(kp, "left") < 0


# --- select_side -----------------------------------------------------------
def test_select_side_picks_higher_confidence():
    kp = make_kp({"right_shoulder": (0, 0), "right_elbow": (0, 0), "right_hip": (0, 0)})
    kp[KEYPOINT_NAMES.index("left_shoulder"), 2] = 0.3
    assert select_side(kp) == "right"


# --- 평가 지표 --------------------------------------------------------------
def test_mae():
    assert mae([1, 2, 3], [2, 2, 5]) == pytest.approx((1 + 0 + 2) / 3)


def test_bias():
    assert bias([1, 2, 3], [2, 2, 5]) == pytest.approx((-1 + 0 - 2) / 3)


def test_mdc():
    first, second = [10, 12, 14, 11], [11, 11, 15, 13]
    diff = np.array(first) - np.array(second)  # [-1, 1, -1, -2]
    assert mdc(first, second) == pytest.approx(1.96 * np.std(diff, ddof=1))


def test_mdc_identical_is_zero():
    assert mdc([5, 6, 7], [5, 6, 7]) == pytest.approx(0.0)


# --- append_csv ------------------------------------------------------------
def test_append_csv_writes_header_once(tmp_path):
    path = tmp_path / "sub" / "out.csv"
    append_csv(path, {"a": 1, "b": "가"})
    append_csv(path, {"a": 2, "b": None})
    with path.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    assert rows == [["a", "b"], ["1", "가"], ["2", ""]]
