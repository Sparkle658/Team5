#!/usr/bin/env python3
"""Restricted SSH deployment receiver, installed root-owned outside each release.

The dedicated authorized_keys entry forces this command. Only `status` and
`deploy <40-character commit SHA>` are accepted; deploy reads a gzip tar on stdin.
The receiver runs as the existing service user, never as root.
"""
from __future__ import annotations

import fcntl
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request

CONFIG = Path("/etc/team5-deploy.json")
MAX_ARCHIVE = 20 * 1024 * 1024
MAX_EXPANDED = 80 * 1024 * 1024
ALLOWED = {"analysis", "backend", "configs", "scripts"}
REQUIRED = {"backend/main.py", "backend/worker.py", "analysis/pose.py",
            "configs/models.json", "scripts/serve_team.py", "pyproject.toml"}


class DeploymentError(RuntimeError):
    pass


def parse_command(command: str) -> tuple[str, str | None]:
    if command == "status":
        return "status", None
    match = re.fullmatch(r"deploy ([0-9a-f]{40})", command)
    if not match:
        raise DeploymentError("Only status or deploy <full commit SHA> is allowed.")
    return "deploy", match[1]


def extract_bundle(archive: Path, destination: Path) -> None:
    """Validate the complete archive before writing; never extract links or data."""
    with tarfile.open(archive, "r:gz") as bundle:
        members = []
        seen, regular, size = set(), set(), 0
        for member in bundle:
            if len(members) >= 2000:
                raise DeploymentError("Too many archive entries.")
            path = PurePosixPath(member.name)
            if (path.is_absolute() or ".." in path.parts or not path.parts
                    or path.parts[0] not in ALLOWED | {"pyproject.toml"}
                    or (path.parts[0] == "pyproject.toml" and not member.isfile())
                    or any(part.startswith(".") and part != ".gitkeep" for part in path.parts)
                    or not (member.isdir() or member.isfile()) or str(path) in seen):
                raise DeploymentError(f"Disallowed archive entry: {member.name}")
            seen.add(str(path))
            if member.isfile():
                regular.add(str(path))
                size += member.size
                if size > MAX_EXPANDED:
                    raise DeploymentError("Expanded archive is too large.")
            members.append(member)
        if not REQUIRED <= regular:
            raise DeploymentError("Archive is too large or required application files are missing.")
        for member in members:
            target = destination / member.name
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.extractfile(member) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
                target.chmod(0o644)


def run(args, *, cwd=None, timeout=900) -> subprocess.CompletedProcess:
    return subprocess.run(args, cwd=cwd, stdin=subprocess.DEVNULL, check=True, timeout=timeout)


def service(config: dict, operation: str) -> None:
    run(["sudo", "-n", "systemctl", operation, config["service"]], timeout=60)


def atomic_link(target: Path, link: Path) -> None:
    temporary = link.with_name(f".{link.name}-{os.getpid()}")
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(target)
    temporary.replace(link)


def healthy(config: dict) -> bool:
    try:
        with urllib.request.urlopen(config["health_url"], timeout=3) as response:
            if response.status != 200 or json.load(response).get("status") != "ok":
                return False
        pid = subprocess.check_output(
            ["systemctl", "show", config["service"], "--property=MainPID", "--value"],
            text=True, timeout=5).strip()
        children = Path(f"/proc/{pid}/task/{pid}/children").read_text().split()
        commands = [Path(f"/proc/{child}/cmdline").read_bytes().split(b"\0") for child in children]
        return any(b"backend.worker" in args for args in commands) and any(b"uvicorn" in args for args in commands)
    except (OSError, ValueError, subprocess.SubprocessError):
        return False


def wait_healthy(config: dict, timeout=60) -> None:
    deadline, consecutive = time.monotonic() + timeout, 0
    while time.monotonic() < deadline:
        consecutive = consecutive + 1 if healthy(config) else 0
        if consecutive >= 2:
            return
        time.sleep(2)
    raise DeploymentError("API and analysis worker did not become healthy.")


def wait_for_analysis(config: dict, timeout=300) -> None:
    database = Path(config["data_dir"]) / "app.sqlite3"
    if not database.exists():
        return
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=5) as connection:
            count = connection.execute("SELECT count(*) FROM analyses WHERE status='processing'").fetchone()[0]
        if not count:
            return
        time.sleep(5)
    raise DeploymentError("An analysis is still running; retry deployment after it finishes.")


def backup_database(config: dict, root: Path, release: Path) -> None:
    database = Path(config["data_dir"]) / "app.sqlite3"
    if database.exists():
        directory = root / "database-backups"
        directory.mkdir(mode=0o700, exist_ok=True)
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as source, \
                sqlite3.connect(directory / f"{release.name}.sqlite3") as target:
            source.backup(target)


def activate(config: dict, root: Path, release: Path) -> None:
    current = root / "current"
    previous = current.resolve(strict=True)
    wait_for_analysis(config)
    try:
        service(config, "stop")
        backup_database(config, root, release)
        atomic_link(release, current)
        service(config, "start")
        wait_healthy(config)
    except BaseException:
        print("Deployment failed; restoring the previous code and Python environment.", flush=True)
        service(config, "stop")
        atomic_link(previous, current)
        service(config, "start")
        wait_healthy(config)
        raise
    atomic_link(previous, root / "previous")
    (release / ".deployment-ok").touch()


def prepare(config: dict, release: Path) -> None:
    run([config["python"], "-m", "venv", str(release / ".venv")])
    python = str(release / ".venv/bin/python")
    run([python, "-m", "pip", "install", "--disable-pip-version-check", "--no-input", "-e", f"{release}[backend]"])
    # Load packages and both ONNX models before stopping the healthy release.
    probe = """
import os, sys
from pathlib import Path
from scripts.serve_team import load_config
values = load_config(Path(sys.argv[1]))
assert values['TEAM5_DATA_DIR'] == sys.argv[2], 'Unexpected data directory'
os.environ.update(values)
import backend.main
import backend.worker
from analysis.pose import PoseEstimator
PoseEstimator()
print('Candidate imports, model hashes and model initialization: OK', flush=True)
"""
    run([python, "-c", probe, config["server_config"], config["data_dir"]], cwd=release, timeout=180)


def prune(root: Path) -> None:
    protected = {path.resolve() for path in (root / "current", root / "previous") if path.is_symlink()}
    releases = sorted((root / "releases").iterdir(), key=lambda path: path.stat().st_mtime, reverse=True)
    retained = set(releases[:3]) | protected
    for release in releases:
        if release not in retained and not release.is_symlink() and (release / ".deployment-ok").is_file():
            shutil.rmtree(release)


def deploy(config: dict, sha: str) -> None:
    root = Path(config["root"])
    with (root / "deploy.lock").open("a+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise DeploymentError("Another deployment is already running.") from error
        release = Path(tempfile.mkdtemp(prefix=sha + "-", dir=root / "releases"))
        try:
            with tempfile.NamedTemporaryFile(dir=root) as archive:
                total = 0
                while chunk := sys.stdin.buffer.read(65536):
                    total += len(chunk)
                    if total > MAX_ARCHIVE:
                        raise DeploymentError("Upload exceeds the archive size limit.")
                    archive.write(chunk)
                archive.flush()
                extract_bundle(Path(archive.name), release)
            (release / ".release-sha").write_text(sha + "\n")
            prepare(config, release)
            activate(config, root, release)
            print(f"DEPLOYED {sha}", flush=True)
            try:
                prune(root)
            except OSError as error:
                print(f"Old release cleanup deferred: {error}", flush=True)
        finally:
            if (root / "current").resolve() != release and not (release / ".deployment-ok").exists():
                shutil.rmtree(release)


def main() -> int:
    os.umask(0o077)
    operation, sha = parse_command(os.environ.get("SSH_ORIGINAL_COMMAND", ""))
    config = json.loads(CONFIG.read_text())
    if operation == "status":
        current = Path(config["root"]) / "current"
        marker = current / ".release-sha"
        ok = healthy(config)
        print(json.dumps({"healthy": ok, "commit": marker.read_text().strip() if marker.exists() else "bootstrap",
                          "release": str(current.resolve())}))
        return 0 if ok else 1
    def interrupted(_signum, _frame):
        raise DeploymentError("Deployment interrupted.")
    signal.signal(signal.SIGTERM, interrupted)
    deploy(config, sha)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (DeploymentError, OSError, ValueError, subprocess.SubprocessError, tarfile.TarError) as error:
        print(f"Deployment error: {error}", file=sys.stderr)
        raise SystemExit(1)
