"""CLI compatibility: videos use exactly the server's headless analysis pipeline."""
from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import sys

from analysis.pipeline import analyze_video


def parse_source(src: str) -> int | str:
    return int(src) if src.isdigit() else src


def main() -> None:
    if "--legacy" in sys.argv[1:]:
        from analysis.legacy_live import main as legacy_main
        sys.argv = [arg for arg in sys.argv if arg != "--legacy"]
        legacy_main()
        return
    parser = argparse.ArgumentParser(description="RTMPose-L 영상 분석 (파일은 서버와 동일 계산)")
    parser.add_argument("--legacy", action="store_true", help="기존 YOLO 웹캠 CLI 사용: --legacy --source 0 (별도 legacy 의존성 필요)")
    parser.add_argument("--source", required=True, help="영상 파일 경로")
    parser.add_argument("--side", choices=("left", "right"), required=True)
    parser.add_argument("--facing-direction", choices=("left", "right"), required=True)
    parser.add_argument("--reference-mode", choices=("none", "aruco_pair"), default="none")
    parser.add_argument("--save", action="store_true", help="하위 호환 옵션. 결과는 항상 저장됩니다.")
    parser.add_argument("--session-id")
    parser.add_argument("--data-dir", type=Path, default=Path("data/analyses"))
    args = parser.parse_args()
    if isinstance(parse_source(args.source), int):
        parser.error("Expo 촬영 영상을 --source로 지정하세요. 기존 웹캠은 --legacy --source 0 으로 실행할 수 있습니다.")
    identifier = args.session_id or datetime.now().strftime("cli-%Y%m%d-%H%M%S")
    if Path(identifier).name != identifier:
        parser.error("session-id에는 파일 이름만 사용할 수 있습니다.")
    result = analyze_video(Path(args.source), args.data_dir / identifier, args.side, args.facing_direction,
                           reference_mode=args.reference_mode)
    for name, metric in result["metrics"].items():
        print(name, metric["value"], metric["quality"]["status"])
    print(f"저장 위치: {(args.data_dir / identifier).resolve()}")


if __name__ == "__main__":
    main()
