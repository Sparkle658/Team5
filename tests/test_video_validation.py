"""Video rejection boundaries; tests are provided for user execution only."""
import json
import shutil
import subprocess

import pytest

from backend import video


def metadata(**stream_changes):
    return {"format": {"format_name": "mov,mp4,m4a,3gp,3g2,mj2", "duration": "10"},
            "streams": [{"index": 0, "codec_type": "video", "codec_name": "h264",
                         "width": 1080, "height": 1920, **stream_changes}]}


@pytest.mark.parametrize("stream,message", [
    ({"tags": {"rotate": "invalid"}}, "회전"),
    ({"side_data_list": [{"rotation": 45}]}, "90도"),
    ({"codec_name": "mpeg4"}, "코덱"),
    ({"duration": "61"}, "60초"),
    ({"width": 8192}, "해상도"),
    ({"codec_type": "audio"}, "트랙"),
])
def test_probe_boundaries_are_explicit_rejections(tmp_path, monkeypatch, stream, message):
    monkeypatch.setattr(video, "_run", lambda *args, **kwargs: json.dumps(metadata(**stream)))
    with pytest.raises(video.VideoError, match=message):
        video.validate_and_prepare(tmp_path / "input.mp4", tmp_path / "output", "input.mp4")


def test_extension_does_not_replace_actual_container_validation(tmp_path, monkeypatch):
    probe = metadata()
    probe["format"]["format_name"] = "matroska,webm"
    monkeypatch.setattr(video, "_run", lambda *args, **kwargs: json.dumps(probe))
    with pytest.raises(video.VideoError, match="컨테이너"):
        video.validate_and_prepare(tmp_path / "renamed.mp4", tmp_path / "output", "renamed.mp4")


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="FFmpeg required")
def test_offset_video_playback_matches_original_analysis_timeline(tmp_path):
    from analysis.video_frames import inspect_video

    source = tmp_path / "offset.mp4"
    # Common failure mode: audio begins before the video track's first frame.
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "testsrc2=size=160x120:rate=10:duration=6", "-f", "lavfi", "-i",
                    "anullsrc=channel_layout=mono:sample_rate=8000", "-filter:v", "setpts=PTS+2/TB",
                    "-c:v", "libx264", "-threads", "1", "-c:a", "aac", "-t", "8",
                    "-fps_mode", "passthrough", str(source)], check=True)
    original_bytes = source.read_bytes()
    original_times, _ = video._frame_timeline(source, "v:0", 6)
    assert original_times[0] == 2
    output = tmp_path / "prepared"
    metadata = video.validate_and_prepare(source, output, source.name)
    assert metadata["pain_timeline_verified"] is True
    assert metadata["duration_seconds"] == pytest.approx(6)
    assert (output / metadata["original_file"]).read_bytes() == original_bytes
    # Playback currentTime and frames.csv now have the same first-frame zero.
    playback_times, _ = video._frame_timeline(output / "playback.mp4", "v:0", 6)
    analysis_times = inspect_video(output / metadata["original_file"]).timestamps
    assert playback_times[0] == 0
    assert playback_times == pytest.approx(analysis_times, abs=.001)


@pytest.mark.parametrize("rendered", [[0, .2, .4], [2, 2.1, 2.2], [0, .1]])
def test_mismatched_timeline_disables_linkage_without_rejecting_video(tmp_path, monkeypatch, rendered):
    source, playback = tmp_path / "original.mp4", tmp_path / "playback.mp4"
    monkeypatch.setattr(video, "_frame_timeline", lambda path, *_: ([2, 2.1, 2.2] if path == source else rendered, .1))
    assert video._verify_playback_timeline(source, playback, "0", 8) == (False, 8)
