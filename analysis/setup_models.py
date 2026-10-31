"""Explicit model installation; inference never downloads or substitutes a model."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import ssl
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "configs" / "models.json"


def manifest() -> dict:
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def model_paths(model_dir: Path | None = None) -> dict[str, Path]:
    directory = model_dir or Path(os.environ.get("TEAM5_MODEL_DIR", ROOT / "models"))
    metadata = manifest()
    paths = {kind: directory / metadata[kind]["filename"] for kind in ("pose", "detector")}
    for kind, path in paths.items():
        if not path.is_file():
            raise RuntimeError("모델 파일이 없습니다. python -m analysis.setup_models 를 실행하세요.")
        if sha256(path) != metadata[kind]["sha256"]:
            raise RuntimeError(f"모델 체크섬이 다릅니다: {path.name}. 모델을 다시 설치하세요.")
    return paths


def install(model_dir: Path) -> None:
    import certifi

    model_dir.mkdir(parents=True, exist_ok=True)
    metadata = manifest()
    for kind in ("detector", "pose"):
        spec = metadata[kind]
        destination = model_dir / spec["filename"]
        if destination.is_file() and sha256(destination) == spec["sha256"]:
            print(f"설치됨: {spec['name']}")
            continue
        with tempfile.TemporaryDirectory(dir=model_dir) as directory:
            archive = Path(directory) / "model.zip"
            request = urllib.request.Request(spec["url"], headers={"User-Agent": "Team5-model-installer/1"})
            with urllib.request.urlopen(request, context=ssl.create_default_context(cafile=certifi.where()), timeout=120) as response, archive.open("wb") as output:
                shutil.copyfileobj(response, output)
            with zipfile.ZipFile(archive) as zipped:
                candidates = [entry for entry in zipped.infolist() if entry.filename.endswith(".onnx") and not entry.is_dir()]
                if len(candidates) != 1 or candidates[0].file_size > 1024**3:
                    raise RuntimeError("모델 압축파일의 ONNX 구성이 예상과 다릅니다.")
                staged = Path(directory) / "model.onnx"
                with zipped.open(candidates[0]) as source, staged.open("wb") as output:
                    shutil.copyfileobj(source, output)
            if sha256(staged) != spec["sha256"]:
                raise RuntimeError(f"{spec['name']} 체크섬 불일치: 설치를 중단했습니다.")
            staged.replace(destination)
            print(f"설치 완료: {spec['name']}")


def main() -> None:
    parser = argparse.ArgumentParser(description="고정된 RTMPose-L/YOLOX-s 모델 설치")
    parser.add_argument("--model-dir", type=Path, default=Path(os.environ.get("TEAM5_MODEL_DIR", ROOT / "models")))
    install(parser.parse_args().model_dir)


if __name__ == "__main__":
    main()
