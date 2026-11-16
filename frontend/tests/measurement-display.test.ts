import assert from 'node:assert/strict';
import test from 'node:test';
import { armMetricKey, externalRotationAttemptPeak, isExternalRotationAnalysis, usesCameraVertical, metricLabel, shownMetricKeys } from '../src/lib/measurement-display.ts';
import type { Analysis, ExternalRotationAttempt, Session } from '../src/lib/types.ts';

test('new and empty records use the camera-vertical angle before an analysis exists', () => {
  assert.equal(armMetricKey(), 'arm_elevation_deg');
  assert.equal(armMetricKey({ setup: { reference_mode: 'none' }, analysis: null } as Session), 'arm_elevation_deg');
});

test('raised raw metrics retain camera-vertical definitions in reports and charts', () => {
  const analysis: Analysis = { id: 'new', video_id: 'video', progress: 1, error: null, status: 'completed', result: { metrics: {}, repetitions: [], versions: { metric: 'upper-body-2d-raised-raw-v1', protocol: 'upper-body-side-raised-v1' }, reference_mode: 'none' } };
  const record = { analysis, setup: { reference_mode: 'none' } } as Session;
  assert.equal(armMetricKey(record), 'arm_elevation_deg');
  assert.equal(usesCameraVertical(analysis), true);
  assert.deepEqual(shownMetricKeys(['arm_elevation_deg', 'arm_trunk_angle_deg', 'trunk_tilt_deg'], analysis), ['arm_elevation_deg']);
  assert.deepEqual(shownMetricKeys(['external_rotation_deg', 'arm_elevation_deg'], analysis), ['arm_elevation_deg']);
  assert.equal(metricLabel('arm_trunk_angle_deg', analysis), '팔–표면 기준축 각도 · 이전 기록');
  const legacy = { ...analysis, result: { ...analysis.result!, versions: { metric: '2d-angles-v1' } } };
  assert.equal(usesCameraVertical(legacy), false);
});


test('comfort maximum is shown even with no completed repetitions and does not masquerade as a trunk angle', () => {
  const analysis: Analysis = { id: 'comfort', video_id: 'video', status: 'completed', progress: 1, error: null,
    result: { metrics: {}, repetitions: [], reference_mode: 'none', versions: { protocol: 'upper-body-side-comfort-v1', metric: 'upper-body-2d-comfort-raw-v1' } } };
  assert.equal(armMetricKey({ analysis, setup: { reference_mode: 'none' } } as Session), 'arm_elevation_deg');
  assert.equal(metricLabel('arm_elevation_deg', analysis), '팔 거상각');
  assert.deepEqual(shownMetricKeys(['arm_elevation_deg', 'arm_trunk_angle_deg'], analysis), ['arm_elevation_deg']);
});

test('external rotation uses its own metric before and after analysis and hides legacy null metrics', () => {
  const record = { movement_id: 'shoulder_external_rotation', setup: { movement_id: 'shoulder_external_rotation', reference_mode: 'none' }, analysis: null } as Session;
  assert.equal(armMetricKey(record), 'external_rotation_deg');
  const analysis: Analysis = { id: 'er', video_id: 'video', status: 'completed', progress: 1, error: null,
    result: { metrics: {}, repetitions: [], versions: { protocol: 'upper-body-front-external-rotation-v1', metric: 'external-rotation-2d-v1' } } };
  assert.equal(armMetricKey({ ...record, analysis }), 'external_rotation_deg');
  assert.deepEqual(shownMetricKeys(['external_rotation_deg', 'arm_elevation_deg', 'elbow_angle_deg', 'arm_trunk_angle_deg', 'trunk_tilt_deg'], analysis), ['external_rotation_deg']);
  assert.match(metricLabel('external_rotation_deg', analysis), /최대각 평균/);
});

test('external rotation v1 through v4 results stay readable without a stored protocol', () => {
  for (const metric of ['external-rotation-2d-v1', 'external-rotation-2d-v2', 'external-rotation-2d-v3', 'external-rotation-2d-v4']) {
    const analysis: Analysis = { id: metric, video_id: 'video', status: 'completed', progress: 1, error: null,
      result: { metrics: {}, repetitions: [], versions: { metric } } };
    assert.equal(isExternalRotationAnalysis(analysis), true);
    assert.equal(armMetricKey({ analysis, setup: { reference_mode: 'none' } } as Session), 'external_rotation_deg');
    assert.deepEqual(shownMetricKeys(['external_rotation_deg', 'arm_elevation_deg', 'arm_trunk_angle_deg'], analysis), ['external_rotation_deg']);
    assert.equal(metricLabel('external_rotation_deg', analysis), metric === 'external-rotation-2d-v4'
      ? '능동 외회전각 · 관측 최대각 평균' : '능동 외회전각 · 반복 최대각 평균');
  }
});

test('v4 displays the supported peak, not a higher diagnostic observation or an unmeasurable peak', () => {
  const attempt: ExternalRotationAttempt = { attempt_no: 1, status: 'completed', reason: null,
    start_time_s: 0, end_time_s: 3, peak_time_s: 1.5, peak_angle_deg: 40, peak_measurable: true,
    observed_peak_angle_deg: 48, observed_peak_frame: 12, observed_peak_time_s: 1.2,
    baseline_angle_deg: 0, excursion_deg: 40, peak_support: { method: 'continuous_valid_angle_window',
      minimum_window_seconds: .15, sample_window_seconds: .2, phase_peak_observed: true } };
  assert.equal(externalRotationAttemptPeak(attempt), 40);
  const unmeasurable: ExternalRotationAttempt = { ...attempt, peak_measurable: false,
    peak_support: { ...attempt.peak_support!, phase_peak_observed: false } };
  assert.equal(externalRotationAttemptPeak(unmeasurable), null);
});

test('an unmeasurable peak is not replaced by a lower observed angle while legacy peaks stay readable', () => {
  assert.equal(externalRotationAttemptPeak({ peak_angle_deg: 40, peak_measurable: false }), null);
  assert.equal(externalRotationAttemptPeak({ peak_angle_deg: 40, peak_measurable: true }), 40);
  assert.equal(externalRotationAttemptPeak({ peak_angle_deg: 40 }), 40);
  assert.equal(externalRotationAttemptPeak({ peak_angle_deg: null }), null);
});

test('historical relative results stay visible and are never relabeled as camera-vertical angles', () => {
  const analysis: Analysis = { id: 'old', video_id: 'video', status: 'completed', progress: 1, error: null,
    result: { metrics: {}, repetitions: [], reference_mode: 'aruco_pair', versions: { metric: 'upper-body-2d-v2' } } };
  const record = { analysis, setup: { reference_mode: 'aruco_pair' } } as Session;
  const keys = ['arm_elevation_deg', 'arm_trunk_angle_deg', 'trunk_tilt_deg', 'head_trunk_angle_deg', 'shoulder_rise_ratio'];
  assert.equal(armMetricKey(record), 'arm_trunk_angle_deg');
  assert.deepEqual(shownMetricKeys(keys, analysis), keys);
  assert.match(metricLabel('arm_trunk_angle_deg', analysis), /이전 기록/);
  const v1 = { ...analysis, result: { ...analysis.result!, versions: { metric: '2d-angles-v1' }, reference_mode: undefined } };
  assert.equal(armMetricKey({ ...record, analysis: v1 }), 'arm_trunk_angle_deg');
  assert.equal(metricLabel('arm_trunk_angle_deg', v1), '팔–몸통 각도');
});
