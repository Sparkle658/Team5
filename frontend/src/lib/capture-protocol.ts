/** Filming guidance only. These timings are not diagnostic thresholds. */
export const CAPTURE_PROTOCOL = {
  setupSeconds: 10,
  baselineSeconds: 3,
  targetRepetitions: 5,
  // Silence after each spoken raise/lower cue finishes, before the next cue.
  cueGapSeconds: 2.5,
  maxRecordingSeconds: 59,
} as const;

export const FLEXION_MAX_REPETITIONS = 3;
export const EXTERNAL_ROTATION_PROTOCOL = 'upper-body-front-external-rotation-v1';
export const EXTERNAL_ROTATION_REPETITIONS = 3;
export function isExternalRotation(movementId?: string | null): boolean {
  return movementId === 'shoulder_external_rotation';
}

export type CaptureReferenceMode = 'none' | 'aruco_pair';

/**
 * The measured arm must be the one nearest the (unmirrored) rear camera, so the face
 * points toward the same side of the screen: left arm → face screen-left.
 */
export function facingForSide(side: 'left' | 'right'): 'left' | 'right' {
  return side;
}

export const CAPTURE_SEQUENCE = `구도 확인 → 3초 편하게 정지 → 팔 앞으로 들기 최대 ${FLEXION_MAX_REPETITIONS}회`;

/** Abduction is filmed from the front: the arm moves in the image plane and no markers are used. */
export function isFrontView(movementId?: string | null): boolean {
  return movementId === 'shoulder_abduction' || isExternalRotation(movementId);
}

/** Wording that differs between the side-view (flexion) and front-view (abduction) protocols. */
export function movementCopy(movementId?: string | null) {
  if (isExternalRotation(movementId)) return {
    title: '팔 바깥으로 돌리기 · 정면 촬영',
    sequence: '10초 준비 → 시작 자세 3초 → 바깥으로 돌리고 돌아오기 3회',
    raise: '팔꿈치를 붙이고 손을 바깥으로 돌려 주세요.',
    lower: '처음 자세로 천천히 돌아오세요.',
  };
  return isFrontView(movementId)
    ? { title: '팔 옆으로 들기 · 정면 촬영', sequence: '10초 준비 → 3초 편하게 정지 → 팔 옆으로 들기 5회',
      raise: '팔을 옆으로 천천히 올려 주세요.', lower: '팔을 옆으로 천천히 내려 주세요.' }
    : { title: '팔 앞으로 들기 · 측면 촬영', sequence: CAPTURE_SEQUENCE,
      raise: '팔을 천천히 올려 주세요.', lower: '팔을 천천히 내려 주세요.' };
}

export const CAPTURE_CHECKLIST = [
  '처음 3초 동안 팔을 내린 자연스러운 자세가 담겼는지 확인해요.',
  '귀·어깨·팔꿈치·손목·아래 갈비뼈와 손끝의 전체 이동 범위가 잘리지 않았는지 확인해요.',
  '촬영 중 휴대폰이 움직이거나 몸이 카메라 쪽으로 돌아가지 않았는지 확인해요.',
  '표식을 사용했다면 두 표식이 같은 위치에 붙어 있고, 들뜸·가림이 없는지 확인해요.',
] as const;
