"""Validate actual container/codec and decode every frame before accepting a video."""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path

from backend.settings import MAX_DURATION


class VideoError(ValueError):
    pass


def _run(command: list[str], timeout: int = 300) -> str:
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)
    except FileNotFoundError as exc:
        raise VideoError("ffmpeg와 ffprobe가 필요합니다. 맥에서 brew install ffmpeg를 실행하세요.") from exc
    except subprocess.TimeoutExpired as exc:
        raise VideoError("영상 검증 시간이 초과되었습니다. 더 짧은 영상으로 다시 시도하세요.") from exc
    if result.returncode:
        raise VideoError("영상 프레임을 읽을 수 없습니다. 손상되지 않은 MP4/MOV/M4V를 선택하세요.")
    return result.stdout


def validate_and_prepare(source: Path, directory: Path, original_filename: str) -> dict:
    extension = Path(original_filename).suffix.lower()
    if extension not in {".mp4", ".mov", ".m4v"}:
        raise VideoError("MP4, MOV, M4V 영상만 지원합니다.")
    probe = json.loads(_run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(source)]))
    if "mov" not in probe.get("format", {}).get("format_name", "").split(","):
        raise VideoError("실제 파일이 MP4/MOV/M4V 컨테이너가 아닙니다.")
    streams = [stream for stream in probe.get("streams", []) if stream.get("codec_type") == "video"
               and not stream.get("disposition", {}).get("attached_pic")]
    if len(streams) != 1:
        raise VideoError("하나의 영상 트랙이 있는 파일을 선택하세요.")
    stream = streams[0]
    if stream.get("codec_name") not in {"h264", "hevc"}:
        raise VideoError("H.264 또는 HEVC 코덱 영상만 지원합니다.")
    try:
        duration = float(stream.get("duration") or probe["format"]["duration"])
        width, height = int(stream["width"]), int(stream["height"])
    except (KeyError, ValueError, TypeError) as exc:
        raise VideoError("영상 길이와 해상도를 확인할 수 없습니다.") from exc
    if not math.isfinite(duration) or duration <= 0 or duration > MAX_DURATION:
        raise VideoError("영상은 0초보다 길고 60초 이하여야 합니다.")
    if min(width, height) <= 0 or max(width, height) > 4096:
        raise VideoError("지원 가능한 영상 해상도는 최대 4096픽셀입니다.")
    try:
        rotation = float(stream.get("tags", {}).get("rotate", 0))
        for item in stream.get("side_data_list", []):
            if "rotation" in item:
                rotation = float(item["rotation"])
    except (ValueError, TypeError) as exc:
        raise VideoError("영상 회전 정보를 읽을 수 없습니다.") from exc
    if not math.isfinite(rotation):
        raise VideoError("영상 회전 정보를 읽을 수 없습니다.")
    if abs(rotation / 90 - round(rotation / 90)) > 0.01:
        raise VideoError("90도 단위로 회전한 영상만 지원합니다.")
    index = str(stream["index"])
    # Full decoding is separate from transcoding: never accept a partially readable clip.
    progress = _run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-err_detect", "explode",
                     "-i", str(source), "-map", f"0:{index}", "-an", "-progress", "pipe:1",
                     "-f", "null", "-"])
    decoded_times = [int(line.split("=", 1)[1]) / 1_000_000 for line in progress.splitlines()
                     if line.startswith("out_time_us=") and line.split("=", 1)[1].lstrip("-").isdigit()]
    if not decoded_times or max(decoded_times) <= 0:
        raise VideoError("읽을 수 있는 영상 프레임이 없습니다.")
    if max(decoded_times) > MAX_DURATION + 0.1:
        raise VideoError("실제 디코딩된 영상 길이가 60초를 초과합니다.")
    directory.mkdir(parents=True, exist_ok=True)
    playback = directory / "playback.mp4"
    _run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-y", "-i", str(source),
          "-map", f"0:{index}", "-an", "-c:v", "libx264", "-threads", "2", "-preset", "fast",
          "-crf", "20", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-pix_fmt", "yuv420p",
          "-fps_mode", "passthrough", "-movflags", "+faststart", "-metadata:s:v:0", "rotate=0", str(playback)])
    _run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(playback),
          "-frames:v", "1", "-update", "1", str(directory / "thumbnail.jpg")])
    original = directory / f"original{extension}"
    shutil.move(str(source), original)
    display_width, display_height = (height, width) if round(rotation) % 180 else (width, height)
    return {"original_filename": original_filename, "duration_seconds": duration,
            "width": display_width, "height": display_height, "rotation": rotation,
            "size_bytes": original.stat().st_size, "codec": stream["codec_name"],
            "original_file": original.name, "validation": "full_decode_passed"}
