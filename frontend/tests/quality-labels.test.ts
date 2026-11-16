import assert from 'node:assert/strict';
import test from 'node:test';
import { captureBlockers, externalRotationQualityMessage, qualityReason } from '../src/lib/quality-labels.ts';

const ids = (reasons: string[]) => captureBlockers(reasons).map(blocker => blocker.id);

test('tracking loss is reported as the cause, ahead of its consequences', () => {
  // Arm-elevation reasons from a real 9%-valid analysis.
  const reasons = ['baseline_missing_or_not_still', 'elbow_missing_or_occluded', 'insufficient_valid_duration',
    'multiple_people', 'shoulder_missing_or_occluded', 'tracking_lost'];
  assert.deepEqual(ids(reasons).slice(0, 2), ['other_people', 'occluded']);
});

test('a dark or covered camera reports a missing person first', () => {
  assert.equal(ids(['person_missing', 'shoulder_missing_or_occluded', 'insufficient_valid_duration'])[0], 'no_person');
});

test('archived reference failures never request a retired capture method', () => {
  assert.deepEqual(ids(['reference_mode_none', 'thorax_reference_missing', 'baseline_marker_reference_missing']), []);
  assert.deepEqual(ids(['marker_pair_missing']), []);
});

test('frame-edge guidance only applies to visible body parts', () => {
  assert.deepEqual(ids(['wrist_near_frame_edge']), ['out_of_frame']);
  assert.deepEqual(ids(['marker_outside_frame']), []);
});

test('unmapped limitations fall back to one generic blocker', () => {
  assert.deepEqual(ids(['insufficient_valid_duration']), ['generic']);
});

test('comfortable early stops and partial cycles do not request repeated filming', () => {
  const blockers = captureBlockers(['partial_motion_retained', 'baseline_missing_or_not_still', 'no_valid_repetitions',
    'recording_ended_before_return', 'return_not_observed'], { captureProtocol: 'upper-body-side-comfort-v1' });
  assert.deepEqual(blockers, []);
});

test('comfortable partial recordings still report actual framing problems', () => {
  const blockers = captureBlockers(['partial_motion_retained', 'baseline_missing_or_not_still', 'wrist_near_frame_edge'],
    { captureProtocol: 'upper-body-side-comfort-v1' });
  assert.deepEqual(blockers.map(item => item.id), ['out_of_frame']);
});

test('previous protocols keep baseline and repetition guidance', () => {
  assert.deepEqual(ids(['baseline_missing_or_not_still', 'no_valid_repetitions']), ['baseline', 'repetitions']);
});

test('external rotation guidance never requests side-view filming or completing a painful partial cycle', () => {
  const options = { captureProtocol: 'upper-body-front-external-rotation-v1' };
  assert.deepEqual(captureBlockers(['external_rotation_return_not_observed', 'external_rotation_fewer_than_three_repetitions'], options), []);
  const blockers = captureBlockers(['left_wrist_missing_or_occluded', 'external_rotation_reference_arm_not_hanging'], options);
  assert.match(blockers[0].action, /정면/);
  assert.doesNotMatch(blockers[0].action, /정측면/);
  assert.equal(blockers[1].id, 'external_rotation_setup');
  assert.match(qualityReason('left_wrist_missing_or_occluded'), /왼쪽 손목/);
});

test('front-view abduction uses frontal occlusion guidance while flexion keeps side-view guidance', () => {
  const reasons = ['wrist_missing_or_occluded'];
  const [abduction] = captureBlockers(reasons, { captureProtocol: 'upper-body-front-abduction-v1' });
  assert.match(abduction.action, /정면/);
  assert.doesNotMatch(abduction.action, /정측면/);
  assert.match(captureBlockers(reasons, { captureProtocol: 'upper-body-side-comfort-v1' })[0].action, /정측면/);
});

test('external rotation coordinate failures are not labelled as incorrect filming posture', () => {
  const options = { captureProtocol: 'upper-body-front-external-rotation-v1' };
  const blockers = captureBlockers(['external_rotation_projection_out_of_domain', 'insufficient_valid_duration'], options);
  assert.deepEqual(blockers.map(item => item.id), ['external_rotation_coordinates']);
  assert.match(externalRotationQualityMessage(['external_rotation_projection_out_of_domain'])!, /위치.*추정/);
  assert.match(externalRotationQualityMessage(['external_rotation_forearm_not_horizontal'])!, /자세 조건/);
});

test('a rejected larger motion takes priority over a generic tracking or coverage warning', () => {
  const reasons = ['left_wrist_missing_or_occluded', 'insufficient_valid_duration', 'external_rotation_unrepresentative_repetitions'];
  const blockers = captureBlockers(reasons, { captureProtocol: 'upper-body-front-external-rotation-v1' });
  assert.equal(blockers[0].id, 'external_rotation_repetitions');
  assert.match(externalRotationQualityMessage(reasons)!, /큰 동작.*대표 각도.*계산하지 않았/);
  assert.match(qualityReason('external_rotation_unrepresentative_repetitions'), /작은 동작만/);
});

test('brief, incomplete, and bridged motions retain distinct explanations without posture instructions', () => {
  const options = { captureProtocol: 'upper-body-front-external-rotation-v1' };
  for (const reason of ['external_rotation_motion_too_brief', 'external_rotation_incomplete_larger_attempt', 'external_rotation_bridged_geometry_gap']) {
    assert.ok(captureBlockers([reason], options).every(item => item.id !== 'external_rotation_setup'));
    assert.doesNotMatch(qualityReason(reason), /상세 분석 기록을 확인/);
  }
  assert.match(externalRotationQualityMessage(['external_rotation_motion_too_brief'])!, /짧은 움직임/);
  assert.match(externalRotationQualityMessage(['external_rotation_incomplete_larger_attempt'])!, /완료 반복 평균.*비교하지 않/);
  assert.match(externalRotationQualityMessage(['external_rotation_bridged_geometry_gap'])!, /관찰된 동작을 연결/);
});

test('older external rotation results remain readable without new reason keys', () => {
  assert.equal(externalRotationQualityMessage([]), null);
  assert.match(externalRotationQualityMessage(['external_rotation_invalid_frame_in_attempt'])!, /각도를 계산하지 못한 구간/);
  assert.match(externalRotationQualityMessage(['external_rotation_fewer_than_three_repetitions'])!, /반복이 부족/);
  assert.match(externalRotationQualityMessage(['limited_valid_duration'])!, /계산할 수 있는 구간/);
});

test('a detected external rotation with an unmeasurable peak is distinct from missing motion', () => {
  const reasons = ['external_rotation_forearm_not_horizontal', 'external_rotation_fewer_than_three_repetitions', 'external_rotation_angle_samples_missing', 'external_rotation_peak_not_measurable'];
  const options = { captureProtocol: 'upper-body-front-external-rotation-v1' };
  assert.match(externalRotationQualityMessage(reasons)!, /동작은 확인됐지만 최대각을 계산하지 못한/);
  assert.equal(captureBlockers(reasons, options)[0].id, 'external_rotation_peak');
  const biased = [...reasons, 'external_rotation_unrepresentative_repetitions'];
  assert.match(externalRotationQualityMessage(biased)!, /작은 동작만으로 대표 각도/);
  assert.deepEqual(captureBlockers(biased, options).slice(0, 2).map(item => item.id), ['external_rotation_repetitions', 'external_rotation_peak']);
});

test('unmeasurable angle intervals are not described as lost motion or bridged tracking', () => {
  assert.equal(externalRotationQualityMessage(['external_rotation_angle_samples_missing', 'external_rotation_forearm_not_horizontal']),
    '동작 중 일부 구간의 각도를 계산하지 못했어요.');
  assert.doesNotMatch(qualityReason('external_rotation_angle_samples_missing'), /검출|동작.*끊|연결/);
});

test('separately recorded minor movement does not request filming again or assume its intent', () => {
  const reason = 'external_rotation_minor_movement';
  const options = { captureProtocol: 'upper-body-front-external-rotation-v1' };
  assert.deepEqual(captureBlockers([reason], options), []);
  assert.match(qualityReason(reason), /주요 반복보다 작은 움직임.*별도 기록/);
  assert.doesNotMatch(qualityReason(reason), /준비|실패|검출되지/);
  assert.deepEqual(captureBlockers([reason, 'left_wrist_missing_or_occluded'], options).map(item => item.id), ['occluded']);
});
