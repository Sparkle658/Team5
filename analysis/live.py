"""통합 실행 파일: 카메라/영상에서 팔·몸통 지표를 실시간으로 측정한다. (담당: 팀원 B)

사용 예:
    python -m analysis.live --source 0
    python -m analysis.live --source analysis/sample/sample.mp4 --save

팔(arm.py)과 몸통(trunk.py) 결과를 합치는 일은 이 파일에서만 한다.
"""

from __future__ import annotations

import argparse
import time
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np

from analysis.arm import ArmTracker
from analysis.common import KEYPOINT_NAMES, append_csv, extract_keypoints, is_detected, load_model, select_side
from analysis.trunk import TrunkTracker

# COCO 골격 연결선 (관절점 인덱스 쌍)
SKELETON = [
    (5, 6), (5, 7), (7, 9), (6, 8), (8, 10), (5, 11), (6, 12),
    (11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (0, 5), (0, 6),
]
KP_THR = 0.5

_FONT_CANDIDATES = ["C:/Windows/Fonts/malgun.ttf", "/System/Library/Fonts/AppleSDGothicNeo.ttc",
                    "/usr/share/fonts/truetype/nanum/NanumGothic.ttf"]


def _load_font(size: int = 22):
    """한글 표시용 폰트를 찾는다. 없으면 None (영어로 대신 표시)."""
    try:
        from PIL import ImageFont
    except ImportError:
        return None
    for path in _FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return None


_FONT = _load_font()


def put_text(img: np.ndarray, text: str, org: tuple[int, int], color: tuple[int, int, int],
             fallback: str | None = None) -> np.ndarray:
    """한글을 포함한 문자열을 이미지에 그린다 (OpenCV putText는 한글을 못 그림).

    Args:
        img: BGR 이미지.
        text: 표시할 문자열.
        org: 왼쪽 위 좌표.
        color: BGR 색.
        fallback: 한글 폰트가 없을 때 대신 표시할 영어 문자열.
    """
    if _FONT is None:
        cv2.putText(img, fallback or text, (org[0], org[1] + 20),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)
        return img
    from PIL import Image, ImageDraw

    pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    ImageDraw.Draw(pil).text(org, text, font=_FONT, fill=color[::-1],
                             stroke_width=2, stroke_fill=(0, 0, 0))
    return cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR)


def draw_keypoints(img: np.ndarray, kp: np.ndarray) -> None:
    """관절점과 골격선을 그린다."""
    for a, b in SKELETON:
        if kp[a, 2] >= KP_THR and kp[b, 2] >= KP_THR:
            cv2.line(img, (int(kp[a, 0]), int(kp[a, 1])), (int(kp[b, 0]), int(kp[b, 1])),
                     (0, 255, 0), 2)
    for x, y, c in kp:
        if c >= KP_THR:
            cv2.circle(img, (int(x), int(y)), 4, (0, 0, 255), -1)


def _fmt(v: float | None) -> str:
    return "-" if v is None else f"{v:+.1f}°"


def _r(v: float | None) -> float | None:
    return None if v is None else round(v, 2)


def parse_source(src: str) -> int | str:
    """'0' 같은 숫자는 카메라 번호로, 그 외는 파일 경로로 해석한다."""
    return int(src) if src.isdigit() else src


def main() -> None:
    parser = argparse.ArgumentParser(description="어깨 거상·몸통 기울기 실시간 측정")
    parser.add_argument("--source", default="0", help="카메라 번호(예: 0) 또는 영상 파일 경로")
    parser.add_argument("--save", action="store_true", help="CSV(keypoints/frames/reps) 저장")
    parser.add_argument("--session-id", default=None, help="기본값: 영상 파일 이름 또는 live_날짜_시각")
    parser.add_argument("--weights", default="yolov8n-pose.pt")
    parser.add_argument("--window", type=int, default=5, help="거상 각도 평활화 창 크기")
    parser.add_argument("--data-dir", default="data")
    args = parser.parse_args()

    source = parse_source(args.source)
    is_camera = isinstance(source, int)
    session_id = args.session_id or (
        f"live_{datetime.now():%Y%m%d_%H%M%S}" if is_camera else Path(source).stem
    )
    data_dir = Path(args.data_dir)

    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        raise SystemExit(f"소스를 열 수 없습니다: {args.source}")
    video_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0

    model = load_model(args.weights)
    arm = ArmTracker(window=args.window)
    trunk = TrunkTracker()

    frame_idx = 0
    t_start = time.perf_counter()
    t_prev = t_start
    fps_disp = 0.0
    rep_frames = rep_detected = 0  # detect_rate 계산용 (직전 반복 종료 이후)

    while True:
        ok, frame = cap.read()
        if not ok:
            break
        t = (time.perf_counter() - t_start) if is_camera else frame_idx / video_fps

        # YOLO는 프레임마다 한 번만 호출하고 결과를 두 모듈에 함께 넘긴다
        kp = extract_keypoints(model, frame)
        arm_res = arm.update(kp, t)
        trunk_res = trunk.update(kp, t)

        side = select_side(kp) if kp is not None else None
        detected = kp is not None and is_detected(kp, side)
        rep_frames += 1
        rep_detected += int(detected)

        tilt, baseline = trunk_res["trunk_tilt"], trunk_res["baseline"]
        trunk_ext = (tilt - baseline) if (tilt is not None and baseline is not None) else None

        if args.save:
            if kp is not None:
                for name, (x, y, c) in zip(KEYPOINT_NAMES, kp):
                    append_csv(data_dir / "keypoints.csv", {
                        "session_id": session_id, "frame": frame_idx, "time_s": round(t, 3),
                        "keypoint": name, "x": round(float(x), 1), "y": round(float(y), 1),
                        "conf": round(float(c), 3),
                    })
            append_csv(data_dir / "frames.csv", {
                "session_id": session_id, "frame": frame_idx, "time_s": round(t, 3),
                "phase": trunk_res["phase"], "rep_no": arm_res["rep_no"], "detected": int(detected),
                "elev_raw": _r(arm.elev_raw), "elev_smooth": _r(arm_res["elev"]),
                "trunk_tilt": _r(tilt), "trunk_ext": _r(trunk_ext),
            })

        # 반복 하나가 끝나면 최대 거상 시각의 몸통 젖혀짐을 계산해 reps.csv에 저장
        if arm_res["rep_done"]:
            peak_tilt = trunk.tilt_at(arm_res["peak_time"])
            ext_at_max = (peak_tilt - baseline) if (peak_tilt is not None and baseline is not None) else None
            print(f"rep {arm_res['rep_no']}: max_elev={_fmt(arm_res['max_elev'])}, "
                  f"trunk_ext={_fmt(ext_at_max)}")
            if args.save:
                append_csv(data_dir / "reps.csv", {
                    "session_id": session_id, "rep_no": arm_res["rep_no"],
                    "max_elev": _r(arm_res["max_elev"]), "trunk_tilt_static": _r(baseline),
                    "trunk_ext_at_max": _r(ext_at_max),
                    "time_to_peak_s": None,  # TODO(팀원 A): ArmTracker가 반복 시작 시각을 주면 계산
                    "detect_rate": round(rep_detected / rep_frames, 3),
                })
            rep_frames = rep_detected = 0

        # 화면 표시
        now = time.perf_counter()
        inst = 1.0 / max(now - t_prev, 1e-6)
        fps_disp = inst if fps_disp == 0 else 0.9 * fps_disp + 0.1 * inst
        t_prev = now

        view = frame.copy()
        if kp is not None:
            draw_keypoints(view, kp)
        lines = [
            (f"거상 각도: {_fmt(arm_res['elev'])}", f"Elev: {_fmt(arm_res['elev'])}"),
            (f"몸통 기울기: {_fmt(tilt)} (기준 {_fmt(baseline)})", f"Trunk: {_fmt(tilt)} (base {_fmt(baseline)})"),
            (f"FPS: {fps_disp:.1f}", f"FPS: {fps_disp:.1f}"),
        ]
        for i, (kr, en) in enumerate(lines):
            view = put_text(view, kr, (10, 10 + 30 * i), (255, 255, 255),
                            fallback=en.replace("°", " deg"))
        if baseline is None:
            view = put_text(view, "기준 자세 측정 중: 3초간 정지", (10, 110), (0, 255, 255),
                            fallback="Hold still 3s (baseline)")
        if not detected:
            view = put_text(view, "관절점 미검출", (10, 140), (0, 0, 255), fallback="NO KEYPOINTS")

        cv2.imshow("live", view)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break
        frame_idx += 1

    cap.release()
    cv2.destroyAllWindows()
    if args.save:
        print(f"CSV 저장 위치: {data_dir.resolve()}")


if __name__ == "__main__":
    main()
