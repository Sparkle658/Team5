import assert from 'node:assert/strict';
import test from 'node:test';
import { armMetricKey, isMarkerFree, metricLabel, shownMetricKeys } from '../src/lib/measurement-display.ts';
import type { Analysis, Session } from '../src/lib/types.ts';

test('raised raw metrics retain upper-body marker-free definitions in reports and charts', () => {
  const analysis: Analysis = { id: 'new', video_id: 'video', progress: 1, error: null, status: 'completed', result: { metrics: {}, repetitions: [], versions: { metric: 'upper-body-2d-raised-raw-v1', protocol: 'upper-body-side-raised-v1' }, reference_mode: 'none' } };
  const record = { analysis, setup: { reference_mode: 'none' } } as Session;
  assert.equal(armMetricKey(record), 'arm_elevation_deg');
  assert.equal(isMarkerFree(analysis), true);
  assert.deepEqual(shownMetricKeys(['arm_elevation_deg', 'arm_trunk_angle_deg', 'trunk_tilt_deg'], analysis), ['arm_elevation_deg']);
  assert.equal(metricLabel('arm_trunk_angle_deg', analysis), '팔–흉곽 표식축 각도');
  const legacy = { ...analysis, result: { ...analysis.result!, versions: { metric: '2d-angles-v1' } } };
  assert.equal(isMarkerFree(legacy), false);
});


test('comfort maximum is shown even with no completed repetitions and does not masquerade as a trunk angle', () => {
  const analysis: Analysis = { id: 'comfort', video_id: 'video', status: 'completed', progress: 1, error: null,
    result: { metrics: {}, repetitions: [], reference_mode: 'none', versions: { protocol: 'upper-body-side-comfort-v1', metric: 'upper-body-2d-comfort-raw-v1' } } };
  assert.equal(armMetricKey({ analysis, setup: { reference_mode: 'none' } } as Session), 'arm_elevation_deg');
  assert.equal(metricLabel('arm_elevation_deg', analysis), '팔 거상각');
  assert.deepEqual(shownMetricKeys(['arm_elevation_deg', 'arm_trunk_angle_deg'], analysis), ['arm_elevation_deg']);
});
