import assert from 'node:assert/strict';
import test from 'node:test';
import { assessRom, elevationAngle, normFor } from '../src/lib/rom-assessment.ts';
import { GILL_ABDUCTION, GILL_FLEXION } from '../src/lib/rom-norms.ts';
import { GILL_EXTERNAL_ROTATION } from '../src/lib/rom-external-rotation-norms.ts';
import { metricValue } from '../src/lib/session-data.ts';
import type { Analysis, Session } from '../src/lib/types.ts';

const now = new Date('2026-06-01T00:00:00Z');
const male42 = { birthYear: 1984, sex: 'male' as const };

test('norm tables cover every Gill band for both sexes and all three movements', () => {
  for (const rows of [GILL_FLEXION, GILL_ABDUCTION, GILL_EXTERNAL_ROTATION]) {
    assert.equal(rows.length, 28);
    assert.equal(rows.filter(row => row.maxAge === null).length, 2);
  }
  // Spot checks against Gill 2020 Tables 1–2.
  assert.deepEqual(normFor('shoulder_flexion', 'male', 22, 'right').stats, { mean: 170.8, sd: 18.2, median: 179, q1: 170, q3: 180 });
  assert.equal(normFor('shoulder_abduction', 'female', 90, 'right').stats.mean, 119.5);
  assert.equal(normFor('shoulder_flexion', 'female', 16, 'left').clamped, true);
  // Gill Table 3, not the historical Kinect cutoff or the elevation table.
  assert.deepEqual(normFor('shoulder_external_rotation', 'male', 22, 'right').stats,
    { mean: 62.3, sd: 15.9, median: 65, q1: 47, q3: 75 });
  assert.deepEqual(normFor('shoulder_external_rotation', 'female', 22, 'left').stats,
    { mean: 72.9, sd: 13.2, median: 75, q1: 65, q3: 80 });
  assert.equal(normFor('shoulder_external_rotation', 'female', 90, 'right').stats.q1, 20);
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
  assert.equal(result.functional!.met, true);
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

test('external rotation uses the shared Q1 and mean minus 2SD boundaries, not 59.1 or 90 degrees', () => {
  const result = (angle: number) => assessRom({ movement: 'shoulder_external_rotation', side: 'right', angle, profile: male42, now })!;
  const stats = normFor('shoulder_external_rotation', 'male', 42, 'right').stats;
  assert.equal(stats.q1, 45);
  const lowBoundary = stats.mean - 2 * stats.sd;
  assert.equal(result(stats.q1).level, 'typical');
  assert.equal(result(stats.q1 - .01).level, 'below');
  assert.equal(result(lowBoundary).level, 'below');
  assert.equal(result(lowBoundary - .01).level, 'low');
  assert.equal(result(lowBoundary - .01).urgency, 'consult');
  for (const angle of [50, 59.09, 59.1, 81.880179]) {
    assert.equal(result(angle).level, 'typical');
    assert.equal(result(angle).urgency, 'none');
    assert.equal(result(angle).levelLabel, '또래 일반 범위');
  }
});

test('external rotation chooses the actual age, sex and side row', () => {
  const input = { movement: 'shoulder_external_rotation' as const, side: 'right' as const, angle: 55, now };
  assert.equal(assessRom({ ...input, profile: { birthYear: 2004, sex: 'male' } })!.level, 'typical');
  assert.equal(assessRom({ ...input, profile: { birthYear: 2004, sex: 'female' } })!.level, 'below');
  const male22 = { birthYear: 2004, sex: 'male' as const };
  assert.equal(assessRom({ ...input, angle: 46, side: 'left', profile: male22 })!.level, 'typical');
  assert.equal(assessRom({ ...input, angle: 46, side: 'right', profile: male22 })!.level, 'below');
  assert.equal(assessRom({ ...input, profile: { birthYear: 1936, sex: 'female' } })!.peer?.ageBand, '85세 이상 여성');
});

test('external rotation never inherits elevation-specific arc, shoulder-height or daily-task checks', () => {
  const result = assessRom({ movement: 'shoulder_external_rotation', side: 'right', angle: 30, profile: male42, now,
    symptoms: { pain_after: 1 }, painOnsetAngle: 80, other: { movement: 'shoulder_flexion', angle: 90 } })!;
  assert.equal(result.level, 'below');
  assert.equal(result.urgency, 'none');
  assert.equal(result.functional, null);
  assert.deepEqual(result.findings, []);
});

test('external rotation uses the same symptom escalation as the existing two movements', () => {
  const input = { movement: 'shoulder_external_rotation' as const, side: 'right' as const, angle: 40, profile: male42, now };
  assert.equal(assessRom({ ...input, symptoms: { pain_after: 3 } })!.urgency, 'none');
  assert.equal(assessRom({ ...input, symptoms: { pain_after: 4 } })!.urgency, 'consult');
  assert.equal(assessRom({ ...input, angle: 80, symptoms: { pain_after: 7 } })!.urgency, 'prompt');
  for (const stop_reason of ['weakness', 'tingling'] as const) {
    assert.equal(assessRom({ ...input, angle: 80, symptoms: { stop_reason } })!.urgency, 'prompt');
  }
});

test('missing external-rotation angle or profile follows the common card contract', () => {
  const input = { movement: 'shoulder_external_rotation' as const, side: 'right' as const, angle: 80, profile: male42, now };
  assert.equal(assessRom({ ...input, angle: null }), null);
  assert.equal(assessRom({ ...input, angle: NaN }), null);
  assert.equal(assessRom({ ...input, profile: null })!.level, 'unrated');
  assert.equal(assessRom({ ...input, profile: null })!.peer, null);
});

test('saved caution angles remain comparable without rewriting the record or using a global peak', () => {
  const record = { analysis: { status: 'completed', result: {
    metrics: { external_rotation_deg: { value: 81.880179, quality: { status: 'caution' } } },
    research_reference: { threshold_deg: 59.1, threshold_comparison: 'unavailable' },
    observed_motion: { max_angle_deg: 89 },
  } } } as unknown as Session;
  const before = JSON.stringify(record);
  const result = assessRom({ movement: 'shoulder_external_rotation', side: 'right',
    angle: metricValue(record, 'external_rotation_deg'), profile: male42, now })!;
  assert.equal(result.angle, 81.880179);
  assert.equal(result.level, 'typical');
  assert.equal(JSON.stringify(record), before);
  record.analysis!.result!.metrics.external_rotation_deg.quality.status = 'unavailable';
  assert.equal(assessRom({ movement: 'shoulder_external_rotation', side: 'right',
    angle: metricValue(record, 'external_rotation_deg'), profile: male42, now }), null);
});
