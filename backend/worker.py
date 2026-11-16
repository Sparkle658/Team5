"""One local CPU worker. Start with ``python -m backend.worker``."""
from __future__ import annotations

import argparse
import json
import logging
import shutil
import time
from pathlib import Path

from backend import db
from backend.schemas import AnalysisMetrics
from backend.settings import DATA_DIR

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt

log = logging.getLogger("team5.worker")


def lock_exclusive(lock) -> None:
    """Raise BlockingIOError when another worker holds the lock (macOS/Linux: flock, Windows: msvcrt)."""
    if fcntl is not None:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return
    lock.seek(0)
    try:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError as exc:
        raise BlockingIOError from exc


def recover_interrupted(data_dir: Path) -> None:
    with db.transaction(data_dir) as connection:
        connection.execute("""UPDATE analyses SET status='queued',progress=0,error=NULL,updated_at=?
            WHERE status='processing'""", (db.now(),))


def claim(data_dir: Path):
    with db.transaction(data_dir) as connection:
        row = connection.execute("SELECT * FROM analyses WHERE status='queued' ORDER BY created_at LIMIT 1").fetchone()
        if row is None:
            return None
        connection.execute("UPDATE analyses SET status='processing',progress=0,error=NULL,updated_at=? WHERE id=?",
                           (db.now(), row["id"]))
        return dict(row)


def process_job(data_dir: Path, job: dict, estimator):
    from analysis.pipeline import analyze_video

    analysis_id = job["id"]
    temporary = data_dir / "analyses" / f".{analysis_id}.tmp"
    final = data_dir / "analyses" / analysis_id
    last_progress = -1.0

    def progress(value: float):
        nonlocal last_progress
        value = max(0.0, min(0.99, float(value)))
        if value - last_progress < 0.02:
            return
        with db.transaction(data_dir) as connection:
            connection.execute("UPDATE analyses SET progress=?,updated_at=? WHERE id=?", (value, db.now(), analysis_id))
        last_progress = value

    try:
        if temporary.exists():
            shutil.rmtree(temporary)
        temporary.mkdir(parents=True)
        with db.reader(data_dir) as connection:
            video = connection.execute("SELECT metadata FROM videos WHERE id=?", (job["video_id"],)).fetchone()
        if video is None:
            raise ValueError("원본 영상 정보를 찾을 수 없습니다.")
        metadata = json.loads(video["metadata"])
        source = data_dir / "videos" / job["video_id"] / metadata["original_file"]
        setup = json.loads(job["setup"])
        if setup.get("reference_mode", "none") != "none":
            raise ValueError("이전 측정 방식의 대기 작업입니다. 현재 촬영 방식으로 다시 분석해 주세요.")
        result = analyze_video(source, temporary, side=setup["side"],
                               facing_direction=setup["facing_direction"], progress=progress, estimator=estimator,
                               movement_id=setup.get("movement_id", "shoulder_flexion"),
                               capture_protocol=setup.get("capture_protocol"))
        # A malformed/nonfinite result must never become a successful API record.
        result["metrics"] = AnalysisMetrics.model_validate(result["metrics"]).model_dump(mode="json", exclude_unset=True)
        serialized = db.encode(result)
        (temporary / "result.json").write_text(serialized, encoding="utf-8")
        if final.exists():
            shutil.rmtree(final)
        temporary.rename(final)
        with db.transaction(data_dir) as connection:
            connection.execute("""UPDATE analyses SET status='completed',progress=1,result=?,error=NULL,updated_at=?
                WHERE id=?""", (serialized, db.now(), analysis_id))
        log.info("Completed %s", analysis_id)
    except Exception as exc:
        log.exception("Failed %s", analysis_id)
        with db.transaction(data_dir) as connection:
            connection.execute("UPDATE analyses SET status='failed',result=NULL,error=?,updated_at=? WHERE id=?",
                               (f"분석을 완료하지 못했습니다: {str(exc)[:500]}", db.now(), analysis_id))
    finally:
        if temporary.exists():
            try:
                shutil.rmtree(temporary)
            except OSError:
                log.exception("Temporary analysis files could not be removed: %s", analysis_id)


def main():
    parser = argparse.ArgumentParser(description="Team5 RTMPose CPU 분석 작업자")
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    args = parser.parse_args()
    data_dir = args.data_dir.expanduser().resolve()
    db.initialize(data_dir)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    with (data_dir / "worker.lock").open("a+") as lock:
        try:
            lock_exclusive(lock)
        except BlockingIOError:
            raise SystemExit("이미 같은 저장소의 분석 작업자가 실행 중입니다.")
        recover_interrupted(data_dir)
        estimator = None
        log.info("Waiting for queued analyses in %s", data_dir)
        try:
            while True:
                job = claim(data_dir)
                if job is None:
                    time.sleep(1)
                    continue
                if estimator is None:
                    try:
                        from analysis.pose import PoseEstimator
                        estimator = PoseEstimator()
                    except Exception as exc:
                        log.exception("Model initialization failed")
                        with db.transaction(data_dir) as connection:
                            connection.execute("UPDATE analyses SET status='failed',error=?,updated_at=? WHERE id=?",
                                               (f"모델 준비가 필요합니다. python -m analysis.setup_models 실행 후 재분석하세요. {str(exc)[:300]}",
                                                db.now(), job["id"]))
                        continue
                estimator.reset()
                process_job(data_dir, job, estimator)
        except KeyboardInterrupt:
            log.info("Worker stopped; interrupted jobs recover on next start.")


if __name__ == "__main__":
    main()
