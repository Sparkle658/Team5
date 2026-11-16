import assert from 'node:assert/strict';
import test from 'node:test';
import { trendChange } from '../src/lib/trend-change.ts';

test('angle and pain use opposite color directions', () => {
  assert.equal(trendChange('arm_elevation_deg', 90, 110)?.tone, 'positive');
  assert.equal(trendChange('external_rotation_deg', 60, 40)?.tone, 'negative');
  assert.equal(trendChange('pain', 6, 3)?.tone, 'positive');
  assert.equal(trendChange('pain', 3, 6)?.tone, 'negative');
});

test('missing measurements cannot create a change', () => {
  assert.equal(trendChange('pain', null, 0), null);
  assert.equal(trendChange('arm_elevation_deg', 0, undefined), null);
  assert.equal(trendChange('arm_elevation_deg', NaN, 90), null);
});

test('unchanged, rounded zero and directionless metrics stay neutral', () => {
  assert.equal(trendChange('arm_elevation_deg', 90, 90.01)?.tone, 'neutral');
  assert.equal(trendChange('pain', 0, 0)?.tone, 'neutral');
  assert.equal(trendChange('head_trunk_angle_deg', 8, 12)?.tone, 'neutral');
  assert.equal(trendChange('trunk_tilt_deg', 15, 10)?.tone, 'neutral');
});
