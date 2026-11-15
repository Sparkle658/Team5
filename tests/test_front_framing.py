import numpy as np
import pytest
from analysis.common import KEYPOINT_NAMES
from analysis.framing import FramingConfig
from analysis.front_framing import evaluate_front_framing


def pose():
    points = np.zeros((17, 3))
    coords = {'nose': (400, 250), 'right_shoulder': (340, 330), 'left_shoulder': (460, 330),
              'right_elbow': (340, 430), 'left_elbow': (460, 430),
              'right_wrist': (340, 430), 'left_wrist': (460, 530),
              'right_hip': (350, 600), 'left_hip': (450, 600)}
    for name, xy in coords.items():
        points[KEYPOINT_NAMES.index(name)] = [*xy, .95]
    return points


def check(points, stage='external_rotation', reason=None):
    return evaluate_front_framing(points, 800, 1000, 'right', stage, FramingConfig.load(), reason)


def test_er_start_can_have_zero_projected_tested_forearm():
    result = check(pose())
    assert result['status'] == 'ready'
    assert result['framing_version'] == 'front-framing-v1'
    assert 'true_elbow_angle_not_verified' in result['limitations']
    assert 'arm_elevation_deg' not in result['measurements']


@pytest.mark.parametrize('part', ['left_wrist', 'right_wrist', 'left_shoulder', 'right_hip', 'nose'])
def test_both_sides_and_framing_landmarks_required(part):
    points = pose()
    points[KEYPOINT_NAMES.index(part), 2] = .1
    assert check(points)['guidance_code'] == 'landmarks_uncertain'


@pytest.mark.parametrize('delta,expected', [(-250, 'move_screen_right'), (350, 'move_screen_left')])
def test_reserved_er_path_requires_clearance(delta, expected):
    points = pose()
    points[:, 0] += delta
    assert check(points)['guidance_code'] == expected


def test_abduction_checks_room_above_the_shoulder():
    points = pose()
    points[:, 0] += 70  # Center the raised-arm envelope, not just the torso.
    assert check(points, 'front_abduction')['status'] == 'ready'
    points[:, 1] -= 80
    assert check(points, 'front_abduction')['guidance_code'] == 'move_farther'


@pytest.mark.parametrize('reason', ['person_missing', 'multiple_people'])
def test_no_person_never_ready(reason):
    assert check(None, reason=reason)['guidance_code'] == reason
