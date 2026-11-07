"""Run the shared API and one analysis worker with identical storage settings.

User-run only: python scripts/serve_team.py [--config /path/to/.env.server]
No database access, migration or model download happens during module import.
"""
from __future__ import annotations

import argparse
import fcntl
import importlib.util
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {"TEAM5_DATA_DIR", "TEAM5_MODEL_DIR", "TEAM5_HOST", "TEAM5_PORT", "TEAM5_PUBLIC_API_URL"}


def load_config(path: Path) -> dict[str, str]:
    """Read literal KEY=VALUE lines; never source shell or expand commands."""
    values = {key: os.environ[key] for key in ALLOWED if key in os.environ}
    if not path.is_file():
        raise ValueError(f"설정 파일이 없습니다: {path}\n.env.server.example을 .env.server로 복사해 주세요.")
    for number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not separator or key not in ALLOWED or not value:
            raise ValueError(f"{path.name}:{number}: 지원하는 KEY=VALUE 설정을 입력해 주세요.")
        if value.startswith(("'", '"')):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError(f"{path.name}:{number}: 따옴표를 닫아 주세요.")
            value = value[1:-1]
        if not value or "\x00" in value:
            raise ValueError(f"{path.name}:{number}: 빈 값은 사용할 수 없습니다.")
        values[key] = value
    for key, default in (("TEAM5_DATA_DIR", "data"), ("TEAM5_MODEL_DIR", "models")):
        directory = Path(values.get(key, default)).expanduser()
        values[key] = str((directory if directory.is_absolute() else ROOT / directory).resolve())
    values.setdefault("TEAM5_HOST", "0.0.0.0")
    values.setdefault("TEAM5_PORT", "8000")
    if not values["TEAM5_PORT"].isdigit() or not 1 <= int(values["TEAM5_PORT"]) <= 65535:
        raise ValueError("TEAM5_PORT는 1–65535 사이의 숫자여야 합니다.")
    public = values.get("TEAM5_PUBLIC_API_URL")
    if public:
        parsed = urlsplit(public)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in {"", "/"}:
            raise ValueError("TEAM5_PUBLIC_API_URL에는 인증정보 없는 http(s) 서버 주소를 입력해 주세요.")
        # Accessing port also rejects malformed/non-numeric/out-of-range values.
        if parsed.port is not None and not 1 <= parsed.port <= 65535:
            raise ValueError("TEAM5_PUBLIC_API_URL의 포트를 확인해 주세요.")
        if parsed.hostname in {"0.0.0.0", "127.0.0.1", "localhost", "::", "::1"}:
            raise ValueError("TEAM5_PUBLIC_API_URL에는 팀원 기기에서 접근할 서버 주소를 입력해 주세요.")
    return values


def preflight(values: dict[str, str]) -> None:
    missing = [name for name in ("uvicorn", "fastapi", "pwdlib", "email_validator", "cv2", "rtmlib", "onnxruntime")
               if importlib.util.find_spec(name) is None]
    if missing:
        raise ValueError(f"의존성이 없습니다: {', '.join(missing)}\n.venv/bin/python -m pip install -e '.[backend,dev]'를 실행하세요.")
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise ValueError("ffmpeg와 ffprobe가 필요합니다. 맥에서는 brew install ffmpeg를 실행하세요.")
    # Catch a still-running development API before starting a second worker.
    host, port = values["TEAM5_HOST"], int(values["TEAM5_PORT"])
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as probe:
        # Match the API listener: TIME_WAIT is reusable, a live listener is not.
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((host, port))
        except OSError as exc:
            raise ValueError(f"{host}:{port}를 사용할 수 없습니다. 기존 API를 종료하거나 서버 설정을 확인하세요.") from exc


def stop_children(children: list[subprocess.Popen]) -> None:
    for child in children:
        if child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGINT)
            except ProcessLookupError:
                pass
    deadline = time.monotonic() + 10
    while any(child.poll() is None for child in children) and time.monotonic() < deadline:
        time.sleep(0.1)
    for child in children:
        if child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        child.wait()


def main() -> int:
    parser = argparse.ArgumentParser(description="같은 설정으로 Team5 공용 API·분석 작업자를 실행합니다.")
    parser.add_argument("--config", type=Path, default=ROOT / ".env.server")
    args = parser.parse_args()
    try:
        values = load_config(args.config.expanduser().resolve())
        preflight(values)
        directory = Path(values["TEAM5_DATA_DIR"])
        directory.mkdir(parents=True, exist_ok=True)
        with (directory / "team-server.lock").open("a+") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ValueError("이 저장소를 사용하는 공용 실행기가 이미 실행 중입니다.") from None
            with (directory / "worker.lock").open("a+") as worker_lock:
                try:
                    fcntl.flock(worker_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    raise ValueError("기존 분석 작업자를 먼저 종료해 주세요.") from None
            env = {**os.environ, **values, "PYTHONUNBUFFERED": "1"}
            commands = [
                [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", values["TEAM5_HOST"], "--port", values["TEAM5_PORT"], "--no-proxy-headers"],
                [sys.executable, "-m", "backend.worker"],
            ]
            public = values.get("TEAM5_PUBLIC_API_URL", f"http://<이 맥의 네트워크 IP>:{values['TEAM5_PORT']}")
            print(f"공용 데이터: {directory}\n공용 모델: {values['TEAM5_MODEL_DIR']}\n팀원 앱 설정: EXPO_PUBLIC_API_URL={public}\nCtrl+C로 API와 작업자를 함께 종료합니다.", flush=True)
            children: list[subprocess.Popen] = []
            stopping = False

            def request_stop(_signal, _frame):
                nonlocal stopping
                stopping = True

            signal.signal(signal.SIGINT, request_stop)
            signal.signal(signal.SIGTERM, request_stop)
            try:
                for command in commands:
                    if stopping:
                        return 0
                    children.append(subprocess.Popen(command, cwd=ROOT, env=env, start_new_session=True))
                while not stopping:
                    for child in children:
                        code = child.poll()
                        if code is not None:
                            print(f"서버 프로세스가 종료되어 나머지도 종료합니다 (exit={code}).", file=sys.stderr)
                            return code if code > 0 else 1
                    time.sleep(0.25)
                return 0
            finally:
                stop_children(children)
    except (ValueError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
