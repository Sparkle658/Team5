/**
 * Phone tilt from the gravity vector. Arm angles are measured against the screen vertical,
 * so in-plane roll of the phone adds directly to every arm angle.
 */
export const LEVEL_TOLERANCE_DEG = 2;
export const PITCH_TOLERANCE_DEG = 10;
export const STABLE_RANGE_DEG = 2;
const MIN_SAMPLES = 5;

export type Vector = { x: number; y: number; z: number };
export type Tilt = { roll: number; pitch: number };
export type LevelState = 'level' | 'tilted' | 'pitched' | 'flat';

const degrees = (radians: number) => radians * 180 / Math.PI;

/**
 * roll: rotation in the screen plane, signed but with a platform-dependent sign.
 * pitch: leaning toward/away from the subject. Both are 0 for an upright portrait phone.
 */
export function tiltFromGravity({ x, y, z }: Vector): Tilt | null {
  if (![x, y, z].every(Number.isFinite) || Math.hypot(x, y, z) === 0) return null;
  return { roll: degrees(Math.atan2(x, Math.abs(y))), pitch: degrees(Math.atan2(Math.abs(z), Math.hypot(x, y))) };
}

export function levelState(tilt: Tilt): LevelState {
  if (tilt.pitch > 45) return 'flat';
  if (Math.abs(tilt.roll) > LEVEL_TOLERANCE_DEG) return 'tilted';
  if (tilt.pitch > PITCH_TOLERANCE_DEG) return 'pitched';
  return 'level';
}

export type DeviceCapture = {
  device_roll_deg: number | null;
  device_roll_range_deg: number | null;
  level_confirmed: boolean;
  tripod_used: boolean;
};

type DeviceFields = { device_roll_deg?: number | null; device_roll_range_deg?: number | null; movement_id?: string };

/** One-line sensor summary for a record; null when the video came without sensor data. */
export function deviceSummary(setup: DeviceFields): string | null {
  if (setup.device_roll_deg == null || setup.device_roll_range_deg == null) return null;
  return `휴대폰 기울기 ${setup.device_roll_deg.toFixed(1)}° · 촬영 중 흔들림 ${setup.device_roll_range_deg.toFixed(1)}°`;
}

/** Plain-language warning when tilt or shake could shift the camera-vertical arm angle. */
export function deviceWarning(setup: DeviceFields): string | null {
  const roll = setup.device_roll_deg;
  const range = setup.device_roll_range_deg;
  if (roll != null && roll > LEVEL_TOLERANCE_DEG) return setup.movement_id === 'shoulder_external_rotation'
    ? `휴대폰이 약 ${roll.toFixed(1)}° 기울어 있었어요. 외회전 추정각에 영향을 줄 수 있어요.`
    : `휴대폰이 약 ${roll.toFixed(1)}° 기울어 있었어요. 팔 각도에 그만큼 오차가 생길 수 있어요.`;
  if (range != null && range > STABLE_RANGE_DEG) return `촬영 중 휴대폰이 ${range.toFixed(1)}° 움직였어요. 삼각대 등으로 고정하면 더 정확해요.`;
  return null;
}

/** Signed roll samples taken while recording; too few samples means the sensor is unknown. */
export function summarizeRoll(rolls: number[]): DeviceCapture {
  const valid = rolls.filter(Number.isFinite);
  if (valid.length < MIN_SAMPLES) return { device_roll_deg: null, device_roll_range_deg: null, level_confirmed: false, tripod_used: false };
  const magnitudes = valid.map(Math.abs).sort((a, b) => a - b);
  const middle = magnitudes.length >> 1;
  const median = magnitudes.length % 2 ? magnitudes[middle] : (magnitudes[middle - 1] + magnitudes[middle]) / 2;
  const range = Math.max(...valid) - Math.min(...valid);
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    device_roll_deg: round(median),
    device_roll_range_deg: round(range),
    level_confirmed: median <= LEVEL_TOLERANCE_DEG,
    tripod_used: range <= STABLE_RANGE_DEG,
  };
}
