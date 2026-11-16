/** Filming guidance only. These timings are not diagnostic thresholds. */
export const CAPTURE_PROTOCOL = {
  baselineSeconds: 3,
  targetRepetitions: 5,
  maxRecordingSeconds: 59,
} as const;

export const FLEXION_MAX_REPETITIONS = 3;
export const EXTERNAL_ROTATION_PROTOCOL = 'upper-body-front-external-rotation-v1';
export const EXTERNAL_ROTATION_REPETITIONS = 3;
export function isExternalRotation(movementId?: string | null): boolean {
  return movementId === 'shoulder_external_rotation';
}

/**
 * The measured arm must be the one nearest the (unmirrored) rear camera, so the face
 * points toward the same side of the screen: left arm → face screen-left.
 */
export function facingForSide(side: 'left' | 'right'): 'left' | 'right' {
  return side;
}

/** Front-view movements keep the arm motion in the image plane. */
export function isFrontView(movementId?: string | null): boolean {
  return movementId === 'shoulder_abduction' || isExternalRotation(movementId);
}
