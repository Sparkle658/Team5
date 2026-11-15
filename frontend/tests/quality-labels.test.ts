import assert from 'node:assert/strict';
import test from 'node:test';
import { captureBlockers, qualityReason } from '../src/lib/quality-labels.ts';

const ids = (reasons: string[], markerFree = true) => captureBlockers(reasons, { markerFree }).map(blocker => blocker.id);

test('tracking loss is reported as the cause, ahead of its consequences', () => {
  // Arm-elevation reasons from a real 9%-valid analysis.
  const reasons = ['baseline_missing_or_not_still', 'elbow_missing_or_occluded', 'insufficient_valid_duration',
    'multiple_people', 'shoulder_missing_or_occluded', 'tracking_lost'];
  assert.deepEqual(ids(reasons).slice(0, 2), ['other_people', 'occluded']);
});

test('a dark or covered camera reports a missing person first', () => {
  assert.equal(ids(['person_missing', 'shoulder_missing_or_occluded', 'insufficient_valid_duration'])[0], 'no_person');
});

test('marker reasons are not blockers when filming without markers', () => {
  assert.deepEqual(ids(['reference_mode_none', 'thorax_reference_missing', 'baseline_marker_reference_missing']), []);
  assert.deepEqual(ids(['marker_pair_missing'], false), ['markers']);
});

test('frame-edge reasons map to framing, not to marker framing', () => {
  assert.deepEqual(ids(['wrist_near_frame_edge']), ['out_of_frame']);
  assert.deepEqual(ids(['marker_outside_frame'], false), ['markers']);
});

test('unmapped limitations fall back to one generic blocker', () => {
  assert.deepEqual(ids(['insufficient_valid_duration']), ['generic']);
});

test('comfortable early stops and partial cycles do not request repeated filming', () => {
  const blockers = captureBlockers(['partial_motion_retained', 'baseline_missing_or_not_still', 'no_valid_repetitions',
    'recording_ended_before_return', 'return_not_observed'], { markerFree: true, captureProtocol: 'upper-body-side-comfort-v1' });
  assert.deepEqual(blockers, []);
});

test('comfortable partial recordings still report actual framing problems', () => {
  const blockers = captureBlockers(['partial_motion_retained', 'baseline_missing_or_not_still', 'wrist_near_frame_edge'],
    { markerFree: true, captureProtocol: 'upper-body-side-comfort-v1' });
  assert.deepEqual(blockers.map(item => item.id), ['out_of_frame']);
});

test('previous protocols keep baseline and repetition guidance', () => {
  assert.deepEqual(ids(['baseline_missing_or_not_still', 'no_valid_repetitions']), ['baseline', 'repetitions']);
});

test('external rotation guidance never requests side-view filming or completing a painful partial cycle', () => {
  const options = { markerFree: true, captureProtocol: 'upper-body-front-external-rotation-v1' };
  assert.deepEqual(captureBlockers(['external_rotation_return_not_observed', 'external_rotation_fewer_than_three_repetitions'], options), []);
  const blockers = captureBlockers(['left_wrist_missing_or_occluded', 'external_rotation_reference_arm_not_hanging'], options);
  assert.match(blockers[0].action, /정면/);
  assert.doesNotMatch(blockers[0].action, /정측면/);
  assert.equal(blockers[1].id, 'external_rotation_setup');
  assert.match(qualityReason('left_wrist_missing_or_occluded'), /왼쪽 손목/);
});
