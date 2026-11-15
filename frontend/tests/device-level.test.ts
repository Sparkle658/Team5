import assert from 'node:assert/strict';
import test from 'node:test';
import { deviceWarning, levelState, summarizeRoll, tiltFromGravity } from '../src/lib/device-level.ts';

const G = 9.81;
const gravityAt = (rollDeg: number, pitchDeg = 0) => {
  const roll = rollDeg * Math.PI / 180;
  const pitch = pitchDeg * Math.PI / 180;
  return { x: G * Math.cos(pitch) * Math.sin(roll), y: -G * Math.cos(pitch) * Math.cos(roll), z: G * Math.sin(pitch) };
};

test('upright portrait phone is level, and roll is the in-plane angle', () => {
  const tilt = tiltFromGravity(gravityAt(0))!;
  assert.ok(Math.abs(tilt.roll) < 1e-9 && tilt.pitch < 1e-9);
  assert.equal(levelState(tilt), 'level');
  assert.ok(Math.abs(tiltFromGravity(gravityAt(5))!.roll - 5) < 1e-9);
});

test('the gravity sign convention does not change the roll magnitude', () => {
  const flipped = gravityAt(4);
  const tilt = tiltFromGravity({ x: -flipped.x, y: -flipped.y, z: -flipped.z })!;
  assert.ok(Math.abs(Math.abs(tilt.roll) - 4) < 1e-9);
});

test('tilt, lean and a phone lying flat are told apart', () => {
  assert.equal(levelState(tiltFromGravity(gravityAt(3))!), 'tilted');
  assert.equal(levelState(tiltFromGravity(gravityAt(0, 15))!), 'pitched');
  assert.equal(levelState(tiltFromGravity(gravityAt(0, 80))!), 'flat');
  assert.equal(tiltFromGravity({ x: 0, y: 0, z: 0 }), null);
});

test('summary uses the median tilt and the full range of movement', () => {
  const steady = summarizeRoll([0.5, -0.4, 0.6, 0.5, -0.5]);
  assert.deepEqual(steady, { device_roll_deg: 0.5, device_roll_range_deg: 1.1, level_confirmed: true, tripod_used: true });
  const handheld = summarizeRoll([3, 4, -1, 5, 3.5]);
  assert.equal(handheld.level_confirmed, false);
  assert.equal(handheld.tripod_used, false);
  assert.equal(handheld.device_roll_range_deg, 6);
});

test('too few samples means the sensor is unknown, not level', () => {
  assert.deepEqual(summarizeRoll([0, 0]), { device_roll_deg: null, device_roll_range_deg: null, level_confirmed: false, tripod_used: false });
  assert.equal(deviceWarning({ device_roll_deg: null, device_roll_range_deg: null }), null);
});

test('tilt warning takes precedence over shake', () => {
  assert.match(deviceWarning({ device_roll_deg: 3.2, device_roll_range_deg: 5 })!, /3\.2°/);
  assert.match(deviceWarning({ device_roll_deg: 1, device_roll_range_deg: 2.5 })!, /움직였어요/);
  assert.equal(deviceWarning({ device_roll_deg: 1, device_roll_range_deg: 1 }), null);
});

test('external rotation warning does not equate phone roll with angular error', () => {
  const warning = deviceWarning({ movement_id: 'shoulder_external_rotation', device_roll_deg: 3.2 });
  assert.match(warning!, /외회전/);
  assert.doesNotMatch(warning!, /그만큼/);
});
