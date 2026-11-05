"""Person-box tracking rules with fake detector/pose models. Execution is left to the user."""
import numpy as np

from analysis.pose import REACQUIRE_FRAMES, PoseEstimator, person_boxes, select_target

FRAME = np.zeros((1000, 1000, 3), dtype=np.uint8)
SUBJECT = [300, 100, 700, 900]
SUBJECT_MOVED = [320, 100, 720, 900]  # arm raised: box shifts but still overlaps strongly
OTHER = [0, 100, 250, 900]            # second person or hanging clothes away from the subject


def estimator(detections):
    """PoseEstimator with fake models; detections is one box list per frame."""
    est = PoseEstimator.__new__(PoseEstimator)
    frames = iter(detections)
    est.detector = lambda frame: np.asarray(next(frames), dtype=float)
    est.pose = lambda frame, bboxes: (np.zeros((1, 17, 2)), np.ones((1, 17)))
    est.reset()
    return est


def reasons(detections):
    est = estimator(detections)
    return ["ok" if est(FRAME) is not None else est.last_reason for _ in detections]


def test_small_background_boxes_are_ignored():
    boxes, reason = person_boxes([SUBJECT, [900, 900, 950, 950]], 1000 * 1000)
    assert reason is None and len(boxes) == 1


def test_no_or_invalid_boxes_report_reason():
    assert person_boxes(np.zeros((0, 4)), 1e6) == ([], "person_missing")
    assert person_boxes([[10, 10, 5, 5]], 1e6) == ([], "invalid_person_box")


def test_first_frame_with_two_people_waits():
    assert select_target([np.array(SUBJECT, float), np.array(OTHER, float)], None) == (None, "multiple_people")


def test_second_box_far_from_subject_keeps_tracking():
    # Previously one such frame discarded the rest of the video as tracking_lost.
    assert reasons([[SUBJECT], [SUBJECT_MOVED, OTHER], [SUBJECT_MOVED]]) == ["ok", "ok", "ok"]


def test_overlapping_ambiguous_boxes_skip_only_that_frame():
    assert reasons([[SUBJECT], [SUBJECT, SUBJECT_MOVED], [SUBJECT]]) == ["ok", "multiple_people", "ok"]


def test_missing_person_then_same_place_resumes():
    assert reasons([[SUBJECT], [], [SUBJECT_MOVED]]) == ["ok", "person_missing", "ok"]


def test_new_location_requires_stable_single_person():
    frames = [[SUBJECT]] + [[OTHER]] * REACQUIRE_FRAMES
    assert reasons(frames) == ["ok"] + ["tracking_lost"] * (REACQUIRE_FRAMES - 1) + ["ok"]


def test_reacquire_count_restarts_when_two_people_appear():
    frames = [[SUBJECT], [OTHER], [OTHER, [600, 100, 990, 900]]] + [[OTHER]] * REACQUIRE_FRAMES
    result = reasons(frames)
    assert result[:3] == ["ok", "tracking_lost", "tracking_lost"]
    assert result[3:] == ["tracking_lost"] * (REACQUIRE_FRAMES - 1) + ["ok"]
