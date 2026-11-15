import assert from 'node:assert/strict';
import test from 'node:test';
import { assessRom, elevationAngle, normFor } from '../src/lib/rom-assessment.ts';
import { GILL_ABDUCTION, GILL_FLEXION } from '../src/lib/rom-norms.ts';
import type { Analysis } from '../src/lib/types.ts';

const now = new Date('2026-06-01T00:00:00Z');
const male42 = { birthYear: 1984, sex: 'male' as const };

test('norm tables cover every Gill band for both sexes and both movements', () => {
  for (const rows of [GILL_FLEXION, GILL_ABDUCTION]) {
    assert.equal(rows.length, 28);
    assert.equal(rows.filter(row => row.maxAge === null).length, 2);
  }
  // Spot checks against Gill 2020 Tables 1–2.
  assert.deepEqual(normFor('shoulder_flexion', 'male', 22, 'right').stats, { mean: 170.8, sd: 18.2, median: 179, q1: 170, q3: 180 });
  assert.equal(normFor('shoulder_abduction', 'female', 90, 'right').stats.mean, 119.5);
  assert.equal(normFor('shoulder_flexion', 'female', 16, 'left').clamped, true);
});

test('levels follow Q1, mean − 2 SD and shoulder height', () => {
  // 40–44 male right flexion: mean 165.5, SD 13.1, Q1 156.
  const level = (angle: number) => assessRom({ movement: 'shoulder_flexion', side: 'right', angle, profile: male42, now })!.level;
  assert.equal(level(160), 'typical');
  assert.equal(level(150), 'below');
  assert.equal(level(130), 'low');
  assert.equal(level(80), 'very_low');
});

test('missing angle yields no assessment', () => {
  assert.equal(assessRom({ movement: 'shoulder_flexion', side: 'right', angle: null, profile: male42, now }), null);
});

test('without birth year and sex, care guidance still applies but peer comparison is skipped', () => {
  const unrated = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 150, profile: null, now })!;
  assert.equal(unrated.level, 'unrated');
  assert.equal(unrated.peer, null);
  assert.equal(unrated.urgency, 'none');
  assert.equal(assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 150, profile: { birthYear: 2030, sex: 'male' }, now })!.peer, null);
  const severe = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 40, profile: null, now })!;
  assert.equal(severe.level, 'very_low');
  assert.equal(severe.urgency, 'prompt');
  const arc = assessRom({ movement: 'shoulder_abduction', side: 'left', angle: 150, profile: undefined, now, painOnsetAngle: 90 })!;
  assert.deepEqual(arc.findings.map(item => item.id), ['painful_arc']);
  assert.equal(arc.urgency, 'consult');
});

test('typical range without symptoms has no urgency or findings', () => {
  const result = assessRom({ movement: 'shoulder_abduction', side: 'left', angle: 160, profile: male42, now, symptoms: { pain_after: 0 } })!;
  assert.equal(result.urgency, 'none');
  assert.deepEqual(result.findings, []);
  assert.equal(result.functional.met, true);
});

test('painful arc onset between 60 and 120 degrees suggests rotator cuff disease', () => {
  const result = assessRom({ movement: 'shoulder_abduction', side: 'right', angle: 150, profile: male42, now, symptoms: { pain_after: 3 }, painOnsetAngle: 85 })!;
  assert.deepEqual(result.findings.map(item => item.id), ['painful_arc']);
  assert.equal(result.urgency, 'consult');
  assert.equal(assessRom({ movement: 'shoulder_abduction', side: 'right', angle: 150, profile: male42, now, painOnsetAngle: 140 })!.findings.length, 0);
});

test('painful stiffness in one or two planes suggests frozen shoulder', () => {
  const single = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 95, profile: male42, now, symptoms: { pain_after: 5 } })!;
  assert.ok(single.findings.some(item => item.id === 'stiffness'));
  const both = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 115, profile: male42, now, symptoms: { pain_after: 5 }, other: { movement: 'shoulder_abduction', angle: 110 } })!;
  assert.ok(both.findings.some(item => item.id === 'stiffness'));
  const painless = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 95, profile: male42, now, symptoms: { pain_after: 0 } })!;
  assert.ok(!painless.findings.some(item => item.id === 'stiffness'));
});

test('low elevation with little pain suggests weakness, and severe signs escalate urgency', () => {
  const weak = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 70, profile: male42, now, symptoms: { pain_after: 1 } })!;
  assert.ok(weak.findings.some(item => item.id === 'weakness'));
  assert.equal(weak.urgency, 'consult');
  assert.equal(assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 40, profile: male42, now })!.urgency, 'prompt');
  assert.equal(assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 160, profile: male42, now, symptoms: { pain_after: 8 } })!.urgency, 'prompt');
  assert.equal(assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 160, profile: male42, now, symptoms: { stop_reason: 'weakness' } })!.urgency, 'prompt');
});

test('arm tingling or neck pain points to a possible neck origin', () => {
  const result = assessRom({ movement: 'shoulder_flexion', side: 'right', angle: 160, profile: male42, now, symptoms: { arm_tingling: true } })!;
  assert.deepEqual(result.findings.map(item => item.id), ['neck']);
  assert.equal(result.urgency, 'none');
});

test('elevation angle uses the camera-vertical metric and falls back to the comfort peak', () => {
  const quality = { status: 'available' as const, valid_duration_ratio: 1, valid_rep_count: 3, longest_missing_seconds: 0, reasons: [], baseline_valid: true, validation_status: 'unvalidated' };
  const base: Analysis = { id: 'a', video_id: 'v', status: 'completed', progress: 1, error: null, result: { metrics: {}, repetitions: [], versions: {} } };
  assert.equal(elevationAngle({ ...base, result: { ...base.result!, metrics: { arm_elevation_deg: { value: 150, baseline: 0, change: 150, unit: 'deg', quality } } } }), 150);
  assert.equal(elevationAngle({ ...base, result: { ...base.result!, observed_motion: { max_angle_deg: 120, max_time_s: 3, min_angle_deg: 5, excursion_deg: 115, tracked_ratio: 1, status: 'available', reasons: [], reference: 'camera_vertical', scope: 'video', completed_count: 1, partial_count: 0 } } }), 120);
  assert.equal(elevationAngle({ ...base, status: 'processing' }), null);
});
