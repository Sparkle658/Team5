"""Video rejection boundaries; tests are provided for user execution only."""
import json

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
