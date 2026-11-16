import assert from 'node:assert/strict';
import test from 'node:test';
import { comparableRecordsForMovement, metricValue } from '../src/lib/session-data.ts';
import type { Metric, Session, Side, Symptoms } from '../src/lib/types.ts';

const record = (symptoms: Partial<Symptoms>) => ({ symptoms, analysis: null }) as Session;

test('patient summaries show post-movement shoulder pain before analysis finishes, including zero', () => {
  assert.equal(metricValue(record({ pain_after: 0, pain_during: 8 }), 'pain'), 0);
  assert.equal(metricValue(record({ pain_after: 3, pain_during: 8 }), 'pain'), 3);
});

test('missing post-movement scores never fall back to a different observation time', () => {
  assert.equal(metricValue(record({ pain_during: 5 }), 'pain'), null);
  assert.equal(metricValue(record({ pain_after: null, pain_during: 0 }), 'pain'), null);
  assert.equal(metricValue(record({ pain_before: 2, pain_after: null }), 'pain'), null);
  assert.equal(metricValue(null, 'pain'), null);
});

const trendRecord = (
  id: string,
  movement: string,
  comparisonKey: string,
  side: Side = 'right',
  status: 'completed' | 'processing' | null = 'completed',
) => ({ id, movement_id: movement, comparison_key: comparisonKey, setup: { side }, analysis: status ? { status } : null }) as Session;

test('each movement retains its own trend when the latest record is external rotation', () => {
  const records = [
    trendRecord('rotation-new', 'shoulder_external_rotation', 'rotation'),
    trendRecord('abduction-new', 'shoulder_abduction', 'abduction'),
    trendRecord('flexion-new', 'shoulder_flexion', 'flexion'),
    trendRecord('flexion-old', 'shoulder_flexion', 'flexion'),
    trendRecord('abduction-old', 'shoulder_abduction', 'abduction'),
    trendRecord('rotation-old', 'shoulder_external_rotation', 'rotation'),
  ];
  const original = [...records];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_flexion'), [records[2], records[3]]);
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_abduction'), [records[1], records[4]]);
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation'), [records[0], records[5]]);
  assert.deepEqual(records, original);
});

test('movement trends preserve comparison conditions and the measured arm', () => {
  const records = [
    trendRecord('new-right', 'shoulder_flexion', 'current'),
    trendRecord('same-key-left', 'shoulder_flexion', 'current', 'left'),
    trendRecord('other-movement', 'shoulder_abduction', 'current'),
    trendRecord('old-protocol', 'shoulder_flexion', 'previous'),
    trendRecord('same-right', 'shoulder_flexion', 'current'),
  ];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_flexion'), [records[0], records[4]]);
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_flexion', 'left'), [records[1]]);
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation'), []);
});

test('a pending record does not replace the selected movement completed comparison group', () => {
  const records = [
    trendRecord('pending', 'shoulder_flexion', 'pending-conditions', 'left', 'processing'),
    trendRecord('completed', 'shoulder_flexion', 'completed-conditions'),
    trendRecord('older', 'shoulder_flexion', 'completed-conditions'),
  ];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_flexion'), [records[1], records[2]]);
});

test('legacy records without a comparison key or known arm are never merged into a trend', () => {
  const known = trendRecord('known', 'shoulder_flexion', 'current');
  const noKey = trendRecord('legacy-no-key', 'shoulder_flexion', '');
  const noSide = { ...trendRecord('legacy-no-side', 'shoulder_flexion', 'current'), setup: {} } as Session;
  assert.deepEqual(comparableRecordsForMovement([known, noKey, noSide], 'shoulder_flexion'), [known]);
  assert.deepEqual(comparableRecordsForMovement([noKey, known], 'shoulder_flexion'), [noKey]);
  assert.deepEqual(comparableRecordsForMovement([noSide, known], 'shoulder_flexion'), [noSide]);
  assert.deepEqual(comparableRecordsForMovement([noKey, trendRecord('older-no-key', 'shoulder_flexion', '')], 'shoulder_flexion'), [noKey]);
});

const rotationRecord = (
  id: string,
  version: 'v1' | 'v2',
  value: number | null,
  status: Metric['quality']['status'] = value === null ? 'unavailable' : 'available',
  side: Side = 'right',
): Session => ({
  ...trendRecord(id, 'shoulder_external_rotation', `rotation-${version}-${side}`, side),
  analysis: { id: `analysis-${id}`, video_id: `video-${id}`, status: 'completed', progress: 1, error: null, result: {
    versions: { metric: `external-rotation-2d-${version}` },
    repetitions: [],
    metrics: { external_rotation_deg: { value, baseline: null, change: null, unit: 'deg', quality: {
      status, valid_duration_ratio: value === null ? 0 : 1, valid_rep_count: value === null ? 0 : 3,
      longest_missing_seconds: 0, reasons: [], baseline_valid: true, validation_status: 'unvalidated',
    } } },
  } },
});

test('a new unavailable external rotation version keeps the older measured trend visible', () => {
  const records = [rotationRecord('new-v2', 'v2', null), rotationRecord('older-v1', 'v1', 30), rotationRecord('oldest-v1', 'v1', 25)];
  const original = [...records];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation'), records.slice(1));
  assert.deepEqual(records, original);
});

test('a measured new version selects only its own group and treats zero as a value', () => {
  const records = [rotationRecord('new-v2', 'v2', 0, 'caution'), rotationRecord('old-v1', 'v1', 30), rotationRecord('older-v2', 'v2', 10)];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation'), [records[0], records[2]]);
});

test('unavailable or non-finite angles cannot displace an older measured comparison group', () => {
  const records = [rotationRecord('unavailable-v2', 'v2', 20, 'unavailable'), rotationRecord('invalid-v2', 'v2', NaN),
    rotationRecord('infinite-v2', 'v2', Infinity), rotationRecord('valid-v1', 'v1', 30)];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation'), [records[3]]);
});

test('measured-group priority retains movement and arm constraints', () => {
  const records = [rotationRecord('new-right', 'v2', null), rotationRecord('measured-left', 'v2', 60, 'available', 'left'),
    rotationRecord('measured-right', 'v1', 30), { ...rotationRecord('different-movement', 'v1', 40), movement_id: 'shoulder_abduction' }];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation', 'right'), [records[2]]);
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation', 'left'), [records[1]]);
});

test('without a measured angle the previous completed-record fallback remains unchanged', () => {
  const records = [trendRecord('pending', 'shoulder_external_rotation', 'pending', 'right', 'processing'),
    rotationRecord('new-v2', 'v2', null), rotationRecord('old-v1', 'v1', null), rotationRecord('older-v2', 'v2', null)];
  assert.deepEqual(comparableRecordsForMovement(records, 'shoulder_external_rotation'), [records[1], records[3]]);
});
