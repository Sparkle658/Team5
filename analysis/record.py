"""촬영 도구: 촬영 조건을 입력받고 웹캠 영상을 녹화한다. (담당: 팀원 B)

사용 예: python -m analysis.record --camera 0
녹화 화면에서 q를 누르면 종료하고 data/sessions.csv에 한 줄을 추가한다.
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path

import cv2

from analysis.common import append_csv

CONDITIONS = ("upright", "slouched", "trunk_extend")
SIDES = ("left", "right")


def ask(prompt: str, choices: tuple[str, ...] | None = None, default: str = "") -> str:
    """터미널에서 값을 입력받는다. choices가 있으면 그 중 하나가 될 때까지 다시 묻는다."""
    hint = f" ({'/'.join(choices)})" if choices else ""
    hint += f" [기본값: {default}]" if default else ""
    while True:
        value = input(f"{prompt}{hint}: ").strip() or default
        if choices is None or value in choices:
            return value
        print(f"  → {', '.join(choices)} 중 하나를 입력하세요.")


def main() -> None:
    parser = argparse.ArgumentParser(description="촬영 조건 입력 + 웹캠 녹화")
    parser.add_argument("--camera", type=int, default=0, help="카메라 번호")
    parser.add_argument("--data-dir", default="data")
    args = parser.parse_args()

    print("=== 촬영 조건 입력 (참여자는 이름 대신 P1, P2 ...) ===")
    info = {
        "participant": ask("participant", default="P1"),
        "condition": ask("condition", CONDITIONS, default="upright"),
        "side": ask("side (카메라 쪽 팔)", SIDES),
        "camera_angle": ask("camera_angle (예: 90 = 정측면)", default="90"),
        "distance_m": ask("distance_m"),
        "camera_height_m": ask("camera_height_m"),
        "lighting": ask("lighting (예: indoor_bright)"),
        "clothing": ask("clothing (예: tight_tshirt)"),
        "notes": ask("notes"),
    }

    now = datetime.now()
    session_id = f"{now:%Y%m%d_%H%M%S}_{info['participant']}_{info['condition']}"
    data_dir = Path(args.data_dir)
    video_path = data_dir / "videos" / f"{session_id}.mp4"
    video_path.parent.mkdir(parents=True, exist_ok=True)

    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        raise SystemExit(f"카메라 {args.camera}을(를) 열 수 없습니다.")
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    writer = cv2.VideoWriter(str(video_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))

    print(f"녹화 중: {video_path}  (q로 종료)")
    n_frames = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        writer.write(frame)
        n_frames += 1
        preview = frame.copy()
        cv2.putText(preview, f"REC {n_frames / fps:5.1f}s  (q: stop)", (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 255), 2)
        cv2.imshow("record", preview)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    cap.release()
    writer.release()
    cv2.destroyAllWindows()

    append_csv(data_dir / "sessions.csv", {
        "session_id": session_id,
        "date": f"{now:%Y-%m-%d}",
        "time": f"{now:%H:%M:%S}",
        "participant": info["participant"],
        "condition": info["condition"],
        "side": info["side"],
        "camera_angle": info["camera_angle"],
        "distance_m": info["distance_m"],
        "camera_height_m": info["camera_height_m"],
        "lighting": info["lighting"],
        "clothing": info["clothing"],
        "device": f"webcam{args.camera}",
        "resolution": f"{width}x{height}",
        "fps": round(fps, 2),
        "model": "",             # 분석 시 live.py 설정으로 채움
        "smoothing_window": "",  # 분석 시 live.py 설정으로 채움
        "video_file": str(video_path.as_posix()),
        "notes": info["notes"],
    })
    print(f"완료: {n_frames}프레임 저장, sessions.csv에 {session_id} 추가")


if __name__ == "__main__":
    main()
