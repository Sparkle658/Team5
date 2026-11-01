/** Filming guidance only. These timings are not diagnostic thresholds. */
export const CAPTURE_PROTOCOL = {
  setupSeconds: 10,
  baselineSeconds: 3,
  targetRepetitions: 5,
  raiseSeconds: 2,
  lowerSeconds: 2,
  maxRecordingSeconds: 59,
} as const;

export type CaptureReferenceMode = 'none' | 'aruco_pair';

export const CAPTURE_SEQUENCE = '10초 준비 → 3초 편하게 정지 → 팔 앞으로 들기 5회';

export const CAPTURE_CHECKLIST = [
  '처음 3초 동안 팔을 내린 자연스러운 자세가 담겼는지 확인해요.',
  '귀·어깨·팔꿈치·손목·아래 갈비뼈와 손끝의 전체 이동 범위가 잘리지 않았는지 확인해요.',
  '촬영 중 휴대폰이 움직이거나 몸이 카메라 쪽으로 돌아가지 않았는지 확인해요.',
  '표식을 사용했다면 두 표식이 같은 위치에 붙어 있고, 들뜸·가림이 없는지 확인해요.',
] as const;
