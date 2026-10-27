"""수동 라벨링 도구: 영상 프레임에서 어깨·골반을 클릭해 몸통 기울기 정답값을 만든다. (담당: 팀원 B)

사용 예:
    python -m analysis.label_tool --video data/videos/S01.mp4 --session-id S01 --measurer B

조작:
    a / d   : 이전 / 다음 프레임 (A / D 는 10프레임씩)
    마우스  : 1번째 클릭 = 어깨, 2번째 클릭 = 골반 (3번째 클릭부터 다시 어깨)
    f       : 사람이 바라보는 방향 전환 (오른쪽 +1 / 왼쪽 -1)
    s       : 현재 프레임의 trunk_tilt 정답값을 ground_truth.csv에 저장
    q / ESC : 종료
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import cv2
import numpy as np

from analysis.common import append_csv

WINDOW = "label_tool"


def tilt_from_points(shoulder: tuple[int, int], hip: tuple[int, int], facing: int) -> float:
    """클릭한 어깨·골반 좌표로 몸통 기울기를 계산한다 (common.trunk_tilt와 같은 기준).

    Args:
        shoulder: 어깨 픽셀 좌표 (x, y).
        hip: 골반 픽셀 좌표 (x, y).
        facing: 바라보는 방향 (+1 오른쪽, -1 왼쪽).

    Returns:
        몸통 기울기(도). 바라보는 방향으로 숙이면 +.
    """
    dx = shoulder[0] - hip[0]
    dy_up = hip[1] - shoulder[1]
    return math.degrees(math.atan2(dx, dy_up)) * facing


class LabelState:
    """라벨링 화면 상태."""

    def __init__(self) -> None:
        self.shoulder: tuple[int, int] | None = None
        self.hip: tuple[int, int] | None = None
        self.facing: int = 1

    def on_mouse(self, event: int, x: int, y: int, flags: int, param: object) -> None:
        """마우스 클릭: 어깨 → 골반 순서로 기록."""
        if event != cv2.EVENT_LBUTTONDOWN:
            return
        if self.shoulder is None or self.hip is not None:
            self.shoulder, self.hip = (x, y), None
        else:
            self.hip = (x, y)


def draw(frame: np.ndarray, state: LabelState, idx: int, n_frames: int) -> np.ndarray:
    """현재 프레임에 클릭 지점과 안내 문구를 그린다."""
    img = frame.copy()
    if state.shoulder:
        cv2.circle(img, state.shoulder, 6, (0, 0, 255), -1)
    if state.hip:
        cv2.circle(img, state.hip, 6, (255, 0, 0), -1)
    if state.shoulder and state.hip:
        cv2.line(img, state.shoulder, state.hip, (0, 255, 255), 2)
        tilt = tilt_from_points(state.shoulder, state.hip, state.facing)
        cv2.putText(img, f"tilt = {tilt:+.1f} deg", (10, 60),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 255), 2)
    facing = "right(+1)" if state.facing > 0 else "left(-1)"
    cv2.putText(img, f"frame {idx}/{n_frames - 1}  facing {facing}", (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
    cv2.putText(img, "click: shoulder -> hip | a/d move | f facing | s save | q quit",
                (10, img.shape[0] - 15), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)
    return img


def main() -> None:
    parser = argparse.ArgumentParser(description="몸통 기울기 수동 라벨링")
    parser.add_argument("--video", required=True, help="영상 파일 경로")
    parser.add_argument("--session-id", default=None, help="기본값: 영상 파일 이름")
    parser.add_argument("--out", default="data/ground_truth.csv")
    parser.add_argument("--measurer", default="", help="라벨링한 사람 (예: A, B)")
    args = parser.parse_args()

    session_id = args.session_id or Path(args.video).stem
    cap = cv2.VideoCapture(args.video)
    if not cap.isOpened():
        raise SystemExit(f"영상을 열 수 없습니다: {args.video}")
    n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1

    state = LabelState()
    cv2.namedWindow(WINDOW)
    cv2.setMouseCallback(WINDOW, state.on_mouse)

    idx, frame = 0, None
    need_read = True
    while True:
        if need_read:
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, new_frame = cap.read()
            if ok:
                frame = new_frame
            need_read = False
        if frame is None:
            raise SystemExit("프레임을 읽지 못했습니다.")

        cv2.imshow(WINDOW, draw(frame, state, idx, n_frames))
        key = cv2.waitKey(30) & 0xFF
        step = {ord("a"): -1, ord("d"): 1, ord("A"): -10, ord("D"): 10}.get(key)
        if step is not None:
            idx = int(np.clip(idx + step, 0, n_frames - 1))
            need_read = True
        elif key == ord("f"):
            state.facing *= -1
        elif key == ord("s"):
            if state.shoulder and state.hip:
                value = tilt_from_points(state.shoulder, state.hip, state.facing)
                append_csv(args.out, {
                    "session_id": session_id,
                    "frame": idx,
                    "target": "trunk_tilt",
                    "true_value": round(value, 2),
                    "method": "manual_label",
                    "measurer": args.measurer,
                })
                print(f"저장: frame={idx}, trunk_tilt={value:+.2f}° → {args.out}")
            else:
                print("어깨와 골반을 모두 클릭한 뒤 저장하세요.")
        elif key in (ord("q"), 27):
            break

    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
