"""Fixed COCO-17 RTMPose adapter. Missing/ambiguous people never become full-frame poses."""
from __future__ import annotations

from pathlib import Path
from importlib.metadata import PackageNotFoundError, version
import numpy as np

from analysis.setup_models import manifest, model_paths


class PoseEstimator:
    def __init__(self, model_dir: Path | None = None) -> None:
        self.manifest = manifest()
        for package, expected in self.manifest.get("runtime_versions", {}).items():
            try:
                installed = version(package)
            except PackageNotFoundError:
                installed = "not-installed"
            if installed != expected:
                raise RuntimeError(f"{package} {expected}가 필요합니다 (현재 {installed}). "
                                   "프로젝트 루트에서 pip install -e '.[backend,dev]'를 실행하세요.")
        from rtmlib import RTMPose, YOLOX

        paths = model_paths(model_dir)
        self.detector = YOLOX(str(paths["detector"]), model_input_size=(640, 640), backend="onnxruntime", device="cpu")
        self.pose = RTMPose(str(paths["pose"]), model_input_size=(288, 384), to_openpose=False, backend="onnxruntime", device="cpu")
        self.reset()

    def reset(self) -> None:
        self._box: np.ndarray | None = None
        self.last_reason: str | None = None
        self._identity_lost = False

    def __call__(self, frame: np.ndarray) -> np.ndarray | None:
        if self._identity_lost:
            self.last_reason = "tracking_lost"
            return None
        boxes = np.asarray(self.detector(frame))
        if len(boxes) != 1:
            self.last_reason = "multiple_people" if len(boxes) > 1 else "person_missing"
            # Once another person appears, identity cannot be recovered safely.
            if len(boxes) > 1 and self._box is not None:
                self._identity_lost = True
            return None
        box = boxes[0, :4].astype(float)
        if not np.isfinite(box).all() or np.any(box[2:] <= box[:2]):
            self.last_reason = "invalid_person_box"
            return None
        if self._box is not None:
            intersection = np.prod(np.maximum(0, np.minimum(box[2:], self._box[2:]) - np.maximum(box[:2], self._box[:2])))
            union = np.prod(box[2:] - box[:2]) + np.prod(self._box[2:] - self._box[:2]) - intersection
            if intersection / max(union, 1) < 0.15:
                self._identity_lost = True
                self.last_reason = "tracking_lost"
                return None
        points, scores = self.pose(frame, bboxes=boxes[:1])
        result = np.column_stack((np.asarray(points)[0], np.asarray(scores)[0])).astype(float)
        if result.shape != (17, 3):
            raise RuntimeError("RTMPose 출력이 COCO 17관절 형식과 다릅니다.")
        self._box = box
        self.last_reason = None
        return result
