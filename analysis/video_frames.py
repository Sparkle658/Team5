"""FFprobe timestamps and FFmpeg autorotation, without frame-index/FPS timing guesses."""
from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import subprocess
import tempfile
from typing import Iterator

import numpy as np


@dataclass(frozen=True)
class VideoInfo:
    width: int
    height: int
    stream_index: int
    timestamps: list[float]
    durations: list[float]
    rotation: float

    @property
    def duration(self) -> float:
        return self.timestamps[-1] + self.durations[-1]


def inspect_video(path: Path) -> VideoInfo:
    result = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)], capture_output=True, text=True, check=True, timeout=120)
    data = json.loads(result.stdout)
    streams = [s for s in data.get("streams", []) if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")]
    if not streams:
        raise ValueError("읽을 수 있는 영상 트랙이 없습니다.")
    stream = streams[0]
    rotation = float(stream.get("tags", {}).get("rotate", 0))
    for side_data in stream.get("side_data_list", []):
        if "rotation" in side_data:
            rotation = float(side_data["rotation"])
    if abs(rotation / 90 - round(rotation / 90)) > 0.01:
        raise ValueError("90도 단위가 아닌 회전 영상은 지원하지 않습니다.")
    width, height = int(stream["width"]), int(stream["height"])
    if round(rotation / 90) % 2:
        width, height = height, width
    result = subprocess.run(["ffprobe", "-v", "error", "-select_streams", str(stream["index"]), "-show_frames", "-show_entries", "frame=best_effort_timestamp_time,pkt_duration_time", "-of", "json", str(path)], capture_output=True, text=True, check=True, timeout=180)
    frames = json.loads(result.stdout).get("frames", [])
    if not frames or any("best_effort_timestamp_time" not in f for f in frames):
        raise ValueError("영상 프레임의 실제 타임스탬프를 읽을 수 없습니다.")
    raw = [float(frame["best_effort_timestamp_time"]) for frame in frames]
    timestamps = [t - raw[0] for t in raw]
    if any(b <= a for a, b in zip(timestamps, timestamps[1:])):
        raise ValueError("영상 타임스탬프가 순서대로 증가하지 않습니다.")
    last = float(frames[-1].get("pkt_duration_time", 0))
    if last <= 0:
        last = timestamps[-1] - timestamps[-2] if len(timestamps) > 1 else float(stream.get("duration", 0))
    if last <= 0 or not np.isfinite(timestamps + [last]).all():
        raise ValueError("영상의 프레임 길이가 유효하지 않습니다.")
    return VideoInfo(width, height, int(stream["index"]), timestamps, [b - a for a, b in zip(timestamps, timestamps[1:])] + [last], rotation)


def iter_frames(path: Path, info: VideoInfo | None = None) -> Iterator[tuple[int, float, float, np.ndarray]]:
    info = info or inspect_video(path)
    size = info.width * info.height * 3
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(path), "-map", f"0:{info.stream_index}", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-pix_fmt", "bgr24", "-f", "rawvideo", "pipe:1"], stdout=subprocess.PIPE, stderr=errors)
        try:
            assert process.stdout is not None
            for index, (timestamp, duration) in enumerate(zip(info.timestamps, info.durations)):
                chunks = bytearray()
                while len(chunks) < size:
                    chunk = process.stdout.read(size - len(chunks))
                    if not chunk:
                        break
                    chunks.extend(chunk)
                if len(chunks) != size:
                    raise ValueError("영상의 일부 프레임을 읽을 수 없습니다.")
                frame = np.frombuffer(chunks, dtype=np.uint8).reshape(info.height, info.width, 3)
                yield index, timestamp, duration, frame
            if process.stdout.read(1):
                raise ValueError("영상 타임스탬프와 디코딩 프레임 수가 다릅니다.")
            if process.wait(timeout=30):
                errors.seek(0)
                raise ValueError("영상 디코딩 실패: " + errors.read(1000).decode(errors="replace"))
        finally:
            if process.poll() is None:
                process.kill()
            process.wait()
            if process.stdout:
                process.stdout.close()
