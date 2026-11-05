"""Fixed COCO-17 RTMPose adapter. Missing/ambiguous people never become full-frame poses."""
from __future__ import annotations

from pathlib import Path
from importlib.metadata import PackageNotFoundError, version
import numpy as np

from analysis.setup_models import manifest, model_paths

# Boxes smaller than this share of the frame are background objects, not the participant.
MIN_BOX_AREA_RATIO = 0.02
# A box continues the track only if it overlaps the previous target box this much.
MATCH_IOU = 0.3
# Two overlapping boxes closer than this margin are ambiguous: skip the frame, keep the track.
AMBIGUITY_MARGIN = 0.2
# After the track is lost, one person must stay in place this many frames before re-acquiring.
REACQUIRE_FRAMES = 5


def box_iou(a: np.ndarray, b: np.ndarray) -> float:
    intersection = np.prod(np.maximum(0, np.minimum(a[2:], b[2:]) - np.maximum(a[:2], b[:2])))
    union = np.prod(a[2:] - a[:2]) + np.prod(b[2:] - b[:2]) - intersection
    return float(intersection / max(union, 1))


def person_boxes(boxes, frame_area: float) -> tuple[list[np.ndarray], str | None]:
    """Valid, large-enough person boxes; the reason explains an empty result."""
    boxes = np.asarray(boxes, dtype=float)
    if boxes.size == 0:
        return [], "person_missing"
    boxes = boxes.reshape(boxes.shape[0], -1)
    valid = [box[:4] for box in boxes if np.isfinite(box[:4]).all() and np.all(box[2:4] > box[:2])]
    if not valid:
        return [], "invalid_person_box"
    large = [box for box in valid if np.prod(box[2:] - box[:2]) >= MIN_BOX_AREA_RATIO * frame_area]
    return large, None if large else "person_missing"


def select_target(boxes: list[np.ndarray], previous: np.ndarray | None) -> tuple[np.ndarray | None, str | None]:
    """Pick the tracked participant's box, or return why this frame has no safe target."""
    if previous is None:
        return (boxes[0], None) if len(boxes) == 1 else (None, "multiple_people")
    overlaps = sorted(((box_iou(box, previous), i) for i, box in enumerate(boxes)), reverse=True)
    best, index = overlaps[0]
    if best < MATCH_IOU:
        return None, "tracking_lost"
    if len(overlaps) > 1 and best - overlaps[1][0] < AMBIGUITY_MARGIN:
        return None, "multiple_people"
    return boxes[index], None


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
        self._candidate: np.ndarray | None = None
        self._candidate_frames = 0

    def _reacquire(self, boxes: list[np.ndarray]) -> np.ndarray | None:
        """Resume only after a single person has stayed in place for REACQUIRE_FRAMES frames."""
        if len(boxes) != 1:
            self._candidate, self._candidate_frames = None, 0
            return None
        box = boxes[0]
        same = self._candidate is not None and box_iou(box, self._candidate) >= MATCH_IOU
        self._candidate_frames = self._candidate_frames + 1 if same else 1
        self._candidate = box
        return box if self._candidate_frames >= REACQUIRE_FRAMES else None

    def __call__(self, frame: np.ndarray) -> np.ndarray | None:
        # Ambiguous frames are skipped one at a time; the track itself is kept.
        boxes, reason = person_boxes(self.detector(frame), frame.shape[0] * frame.shape[1])
        box = None
        if boxes:
            box, reason = select_target(boxes, self._box)
            if reason == "tracking_lost":
                box = self._reacquire(boxes)
            else:
                self._candidate, self._candidate_frames = None, 0
        if box is None:
            self.last_reason = reason
            return None
        points, scores = self.pose(frame, bboxes=np.asarray([box]))
        result = np.column_stack((np.asarray(points)[0], np.asarray(scores)[0])).astype(float)
        if result.shape != (17, 3):
            raise RuntimeError("RTMPose 출력이 COCO 17관절 형식과 다릅니다.")
        self._box = box
        self._candidate, self._candidate_frames = None, 0
        self.last_reason = None
        return result
