import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bindRecordingSymptoms,
  clearPostRecordingSymptoms,
  clearRecordingSymptoms,
  newSymptoms,
  painSourceLabel,
  preRecordingPainPresence,
  setPreRecordingPainPresence,
  setPreRecordingPainScore,
  setAfterPain,
  setArmTinglingPresence,
  setArmTinglingScore,
  setNeckPainPresence,
  setShoulderPainPresence,
  shoulderPainPresence,
  setBeforePain,
  setCompletionStatus,
  setPainOnset,
  setPainOnsetResponse,
  togglePainPhase,
} from '../src/lib/symptom-recording.ts';
import { snapshotSubmission } from '../src/lib/recording-helpers.ts';
import type { Symptoms } from '../src/lib/types.ts';

const time = '2026-11-07T09:00:00+09:00';

test('pre-recording presence survives serialization and binds without an invented score', () => {
  const initial = { present: null, pain: null, recordedAt: null };
  const answered = setPreRecordingPainPresence(initial, true, time);
  assert.deepEqual(initial, { present: null, pain: null, recordedAt: null });
  assert.deepEqual(answered, { present: true, pain: null, recordedAt: time });
  const restored = JSON.parse(JSON.stringify(answered));
  assert.equal(preRecordingPainPresence(restored), true);
  const bound = bindRecordingSymptoms(newSymptoms(), restored, 'camera');
  assert.equal(bound.shoulder_pain_before, true);
  assert.equal(bound.pain_before, null);
  assert.equal(bound.pain_before_recorded_at, null);
  assert.equal(bound.pain_before_source, null);
  const after = setAfterPain(bound, 6, 'after_recording', time);
  assert.equal(after.shoulder_pain_before, true);
  assert.equal(after.pain_before, null);
  assert.equal(clearPostRecordingSymptoms(after).shoulder_pain_before, true);
  assert.equal(clearRecordingSymptoms(after).shoulder_pain_before, null);
  assert.equal(bindRecordingSymptoms(after, restored, 'library').shoulder_pain_before, null);
});

test('pre-recording no-pain and unknown are distinct, and returning to present clears zero', () => {
  const scored = setPreRecordingPainScore(null, 4, time);
  const absent = setPreRecordingPainPresence(scored, false, time);
  assert.deepEqual(absent, { present: false, pain: 0, recordedAt: time });
  const bound = bindRecordingSymptoms(newSymptoms(), absent, 'camera');
  assert.equal(bound.shoulder_pain_before, false);
  assert.equal(bound.pain_before, 0);
  assert.equal(bound.pain_before_recorded_at, time);
  const present = setPreRecordingPainPresence(absent, true, time);
  assert.equal(present.pain, null);
  assert.equal(present.present, true);
  const unknown = setPreRecordingPainPresence(scored, null, time);
  assert.deepEqual(unknown, { present: null, pain: null, recordedAt: null });
  assert.equal(preRecordingPainPresence(unknown), null);
  assert.equal(bindRecordingSymptoms(bound, unknown, 'camera').shoulder_pain_before, null);
  assert.equal(scored.pain, 4);
});

test('pre-recording deliberate score updates preserve the original snapshot and legacy scores', () => {
  const later = '2026-11-07T09:05:00+09:00';
  const legacy = { pain: 3, recordedAt: time };
  assert.equal(preRecordingPainPresence(legacy), true);
  assert.equal(preRecordingPainPresence({ pain: 0, recordedAt: time }), false);
  assert.equal(Object.hasOwn(legacy, 'present'), false);
  const confirmed = setPreRecordingPainPresence(legacy, true, later);
  assert.deepEqual(confirmed, { present: true, pain: 3, recordedAt: time });
  const updated = setPreRecordingPainScore(confirmed, 5, later);
  assert.deepEqual(updated, { present: true, pain: 5, recordedAt: later });
  assert.equal(confirmed.pain, 3);
  assert.equal(bindRecordingSymptoms(newSymptoms(), legacy, 'camera').shoulder_pain_before, true);
  assert.equal(setBeforePain(newSymptoms(), 0, 'recalled', time).shoulder_pain_before, false);
  assert.equal(setBeforePain(newSymptoms(), null, 'recalled', time).shoulder_pain_before, null);
});

test('invalid or contradictory pre-recording snapshots cannot establish a before assessment', () => {
  const previous = setBeforePain(newSymptoms(), 6, 'before_recording', time);
  for (const snapshot of [
    { present: true, pain: null, recordedAt: null },
    { present: true, pain: null, recordedAt: '2026-11-07T09:00:00' },
    { present: true, pain: null, recordedAt: 'invalid' },
    { present: true, pain: 0, recordedAt: time },
    { present: false, pain: 4, recordedAt: time },
    { present: null, pain: 4, recordedAt: time },
    { present: true, pain: 11, recordedAt: time },
  ]) {
    const bound = bindRecordingSymptoms(previous, snapshot, 'camera');
    assert.equal(bound.shoulder_pain_before, null);
    assert.equal(bound.pain_before, null);
    assert.equal(bound.pain_before_recorded_at, null);
    assert.equal(bound.pain_before_source, null);
  }
  assert.throws(() => setPreRecordingPainPresence(null, true, '2026-11-07T09:00:00'), RangeError);
  for (const score of [-1, 11, .5, NaN, Infinity]) assert.throws(() => setPreRecordingPainScore(null, score, time), RangeError);
});

test('shoulder presence persists without inventing a score and clears stale scores on a new answer', () => {
  const before = setBeforePain(newSymptoms(), 4, 'before_recording', time);
  const present = setShoulderPainPresence(before, true, 'after_recording');
  assert.equal(shoulderPainPresence(present), true);
  assert.equal(present.pain_after, null);
  assert.equal(present.pain_after_recorded_at, null);
  assert.equal(JSON.parse(JSON.stringify(present)).shoulder_pain, true);
  const scored = setAfterPain(present, 6, 'after_recording', time);
  assert.equal(shoulderPainPresence(scored), true);
  assert.equal(setShoulderPainPresence(scored, true, 'after_recording').pain_after, 6);
  const absent = setShoulderPainPresence(scored, false, 'after_recording');
  assert.equal(shoulderPainPresence(absent), false);
  assert.equal(absent.pain_after, 0);
  assert.equal(setShoulderPainPresence(absent, true, 'after_recording').pain_after, null);
  const unknown = setShoulderPainPresence(scored, null, 'after_recording');
  assert.equal(shoulderPainPresence(unknown), null);
  assert.equal(unknown.pain_after, null);
  assert.equal(unknown.pain_after_recorded_at, null);
  assert.equal(unknown.pain_before, 4);
  assert.equal(unknown.pain_before_recorded_at, time);
  assert.equal(clearPostRecordingSymptoms(present).shoulder_pain, null);
  const legacy = { ...before, pain_after: 3 };
  delete legacy.shoulder_pain;
  assert.equal(shoulderPainPresence(legacy), true);
  assert.equal(shoulderPainPresence({ ...legacy, pain_after: 0 }), false);
  assert.equal(Object.hasOwn(legacy, 'shoulder_pain'), false);
});

test('neck presence displays an unscored answer and discards the previous score when cleared', () => {
  const present = setNeckPainPresence({ ...newSymptoms(), group_pain: { back: 4 } }, true);
  assert.equal(present.neck_pain, true);
  assert.equal(present.group_pain.neck, undefined);
  const scored = { ...present, group_pain: { ...present.group_pain, neck: 3 } };
  assert.equal(setNeckPainPresence(scored, true).group_pain.neck, 3);
  for (const answer of [false, null]) {
    const next = setNeckPainPresence(scored, answer);
    assert.equal(next.neck_pain, answer);
    assert.deepEqual(next.group_pain, { back: 4 });
    assert.equal(setNeckPainPresence(next, true).group_pain.neck, undefined);
  }
});

test('arm tingling presence never invents a score for a new or legacy response', () => {
  assert.equal(newSymptoms().arm_tingling_score, null);
  const legacy: Symptoms = { ...newSymptoms(), arm_tingling: true, notes: '기존 기록' };
  delete legacy.arm_tingling_score;
  const confirmed = setArmTinglingPresence(legacy, true);
  assert.equal(confirmed.arm_tingling, true);
  assert.equal(confirmed.arm_tingling_score, null);
  assert.equal(confirmed.notes, '기존 기록');
  assert.equal(Object.hasOwn(legacy, 'arm_tingling_score'), false);
  assert.equal(JSON.parse(JSON.stringify(confirmed)).arm_tingling_score, null);

  const frozen = snapshotSubmission({ symptoms: legacy }, null);
  const edited = { symptoms: setArmTinglingScore(legacy, 6) };
  assert.equal(Object.hasOwn(snapshotSubmission(edited, frozen).symptoms, 'arm_tingling_score'), false);
});

test('arm tingling score, absence and unknown remain distinct through answer changes', () => {
  const scored = setArmTinglingScore(newSymptoms(), 6);
  assert.equal(scored.arm_tingling, true);
  assert.equal(scored.arm_tingling_score, 6);
  assert.equal(setArmTinglingPresence(scored, true).arm_tingling_score, 6);

  const absent = setArmTinglingPresence(scored, false);
  assert.equal(absent.arm_tingling, false);
  assert.equal(absent.arm_tingling_score, 0);
  const presentAgain = setArmTinglingPresence(absent, true);
  assert.equal(presentAgain.arm_tingling, true);
  assert.equal(presentAgain.arm_tingling_score, null);
  const unknown = setArmTinglingPresence(scored, null);
  assert.equal(unknown.arm_tingling, null);
  assert.equal(unknown.arm_tingling_score, null);
  assert.equal(scored.arm_tingling_score, 6);
  assert.equal(setArmTinglingScore(scored, 0).arm_tingling, false);
  assert.equal(setArmTinglingScore(scored, null).arm_tingling, null);
  assert.equal(setArmTinglingScore(scored, 10).arm_tingling_score, 10);
});

test('another recording or imported video clears the previous arm tingling severity', () => {
  const original = setArmTinglingScore(newSymptoms(), 5);
  for (const next of [
    clearPostRecordingSymptoms(original),
    clearRecordingSymptoms(original),
    bindRecordingSymptoms(original, { present: false, pain: 0, recordedAt: time }, 'camera'),
    bindRecordingSymptoms(original, undefined, 'library'),
  ]) {
    assert.equal(next.arm_tingling, null);
    assert.equal(next.arm_tingling_score, null);
  }
  assert.equal(original.arm_tingling, true);
  assert.equal(original.arm_tingling_score, 5);
});

test('arm tingling severity accepts only 0–10 integers or an unanswered value', () => {
  for (const score of [-1, 11, 1.5, NaN, Infinity]) {
    assert.throws(() => setArmTinglingScore(newSymptoms(), score), RangeError);
  }
});

test('zero pain is recorded with provenance; clearing an answer clears its provenance', () => {
  const before = setBeforePain(newSymptoms(), 0, 'before_recording', time);
  assert.equal(before.pain_before, 0);
  assert.equal(before.pain_before_recorded_at, time);
  assert.equal(before.pain_before_source, 'before_recording');
  const after = setAfterPain(before, 0, 'after_recording', time);
  assert.equal(after.pain_after, 0);
  assert.equal(after.pain_after_source, 'after_recording');
  const cleared = setAfterPain(setBeforePain(after, null, 'before_recording'), null, 'after_recording');
  assert.equal(cleared.pain_before, null);
  assert.equal(cleared.pain_before_recorded_at, null);
  assert.equal(cleared.pain_before_source, null);
  assert.equal(cleared.pain_after, null);
  assert.equal(cleared.pain_after_recorded_at, null);
  assert.equal(cleared.pain_after_source, null);
});

test('legacy scores keep unknown provenance and a recall records the input time, not video time', () => {
  const legacy: Symptoms = {
    pain_before: 3, pain_during: 5, pain_regions: [], group_pain: {}, neck_pain: null,
    arm_tingling: null, situations: [], treatments: [], exercise: '', notes: 'old record',
  };
  assert.equal(painSourceLabel(legacy.pain_before_source), '입력 시점 미확인');
  const recalled = setBeforePain(legacy, 3, 'recalled', time);
  assert.equal(recalled.pain_before_source, 'recalled');
  assert.equal(recalled.pain_before_recorded_at, time);
  assert.equal(legacy.pain_before_source, undefined);
  assert.equal(legacy.pain_before_recorded_at, undefined);
});

test('a new attempt clears previous post-movement responses while preserving before and context', () => {
  const original: Symptoms = {
    ...setBeforePain(newSymptoms(), 3, 'before_recording', time),
    pain_during: 6, pain_after: 4, pain_after_source: 'after_recording', pain_after_recorded_at: time,
    pain_phases: ['raising'], pain_after_duration: 'ongoing', completion_status: 'stopped', stop_reason: 'pain',
    pain_regions: ['shoulder_side_R'], group_pain: { shoulder: 5 }, neck_pain: true, arm_tingling: true,
    other_pain_location: '손목', other_pain_score: 4, exercise: '걷기', notes: '통증 경과',
  };
  const next = clearPostRecordingSymptoms(original);
  assert.equal(next.pain_before, 3);
  assert.equal(next.pain_before_source, 'before_recording');
  assert.equal(next.pain_before_recorded_at, time);
  assert.equal(next.pain_during, null);
  assert.equal(next.pain_after, null);
  assert.equal(next.pain_after_source, null);
  assert.equal(next.pain_after_recorded_at, null);
  assert.deepEqual(next.pain_phases, []);
  assert.equal(next.pain_after_duration, null);
  assert.equal(next.completion_status, null);
  assert.equal(next.stop_reason, null);
  assert.deepEqual(next.pain_regions, ['shoulder_side_R']);
  assert.equal(next.neck_pain, null);
  assert.equal(next.arm_tingling, null);
  assert.deepEqual(next.group_pain, {});
  assert.equal(next.other_pain_location, '');
  assert.equal(next.other_pain_score, null);
  assert.equal(next.exercise, '걷기');
  assert.equal(next.notes, '통증 경과');
  assert.equal(original.pain_during, 6);
  const imported = clearRecordingSymptoms(original);
  assert.equal(imported.pain_before, null);
  assert.equal(imported.pain_before_source, null);
  assert.equal(imported.pain_before_recorded_at, null);
});

test('a camera attempt binds only its own pre-recording snapshot, including a zero score', () => {
  const previous: Symptoms = {
    ...setBeforePain(newSymptoms(), 7, 'recalled', time),
    pain_during: 9, pain_after: 5, pain_regions: ['upper_arm_R'], notes: '기존 메모',
  };
  const next = bindRecordingSymptoms(previous, { pain: 0, recordedAt: time }, 'camera');
  assert.equal(next.pain_before, 0);
  assert.equal(next.pain_before_source, 'before_recording');
  assert.equal(next.pain_before_recorded_at, time);
  assert.equal(next.pain_during, null);
  assert.equal(next.pain_after, null);
  assert.deepEqual(next.pain_regions, ['upper_arm_R']);
  assert.equal(next.notes, '기존 메모');
  assert.equal(previous.pain_before, 7);
  assert.equal(previous.pain_during, 9);
});

test('library imports and missing or invalid snapshots cannot inherit a direct before score', () => {
  const previous = setBeforePain(newSymptoms(), 3, 'before_recording', time);
  const imported = bindRecordingSymptoms(previous, { pain: 5, recordedAt: time }, 'library');
  assert.equal(imported.pain_before, null);
  assert.equal(imported.pain_before_source, null);
  for (const snapshot of [undefined, null, { pain: null, recordedAt: null },
    { pain: 2, recordedAt: null }, { pain: 2, recordedAt: '2026-11-07T09:00:00' },
    { pain: 20, recordedAt: time }]) {
    const next = bindRecordingSymptoms(previous, snapshot, 'camera');
    assert.equal(next.pain_before, null);
    assert.equal(next.pain_before_source, null);
    assert.equal(next.pain_before_recorded_at, null);
  }
});

test('pain-free is exclusive, and deselection leaves an unanswered rather than zero-pain response', () => {
  let symptoms = togglePainPhase(newSymptoms(), 'raising');
  symptoms = togglePainPhase(symptoms, 'lowering');
  assert.deepEqual(symptoms.pain_phases, ['raising', 'lowering']);
  symptoms = togglePainPhase(symptoms, 'none');
  assert.deepEqual(symptoms.pain_phases, ['none']);
  symptoms = togglePainPhase(symptoms, 'after_movement');
  assert.deepEqual(symptoms.pain_phases, ['after_movement']);
  symptoms = togglePainPhase(symptoms, 'after_movement');
  assert.deepEqual(symptoms.pain_phases, []);
});

test('completion changes clear a previously selected stop reason', () => {
  const stopped: Symptoms = { ...newSymptoms(), completion_status: 'stopped', stop_reason: 'tingling' };
  assert.equal(setCompletionStatus(stopped, 'completed').stop_reason, null);
  assert.equal(setCompletionStatus(stopped, null).stop_reason, null);
  assert.equal(setCompletionStatus(stopped, 'stopped').stop_reason, 'tingling');
  assert.equal(stopped.stop_reason, 'tingling');
});

test('editing new assessment fields cannot mutate an already frozen retry body', () => {
  const legacy: Symptoms = {
    pain_before: 3, pain_during: 5, pain_regions: [], group_pain: {}, neck_pain: null,
    arm_tingling: null, situations: [], treatments: [], exercise: '', notes: 'preserved',
  };
  const pending = snapshotSubmission({ request_id: 'saved-request', symptoms: legacy }, null);
  const edited = { request_id: 'edited-request', symptoms: setAfterPain(legacy, 2, 'recalled', time) };
  assert.deepEqual(snapshotSubmission(edited, pending), { request_id: 'saved-request', symptoms: legacy });
  assert.equal(Object.hasOwn(pending.symptoms, 'pain_after'), false);
  assert.equal(Object.hasOwn(pending.symptoms, 'pain_before_source'), false);
});

test('score and input-time guards reject invalid values', () => {
  for (const pain of [-1, 11, 1.5, NaN, Infinity]) {
    assert.throws(() => setBeforePain(newSymptoms(), pain, 'before_recording', time), RangeError);
    assert.throws(() => setAfterPain(newSymptoms(), pain, 'after_recording', time), RangeError);
  }
  for (const timestamp of ['2026-11-07T09:00:00', 'not-a-time']) {
    assert.throws(() => setBeforePain(newSymptoms(), 2, 'recalled', timestamp), RangeError);
  }
});


test('pain onset links zero time to a video and is cleared for a new recording or no-pain answer', () => {
  const onset = { video_id: 'video-a', time_s: 0, source: 'video_review' as const, reported_at: time };
  const marked = setPainOnset(togglePainPhase(newSymptoms(), 'none'), onset);
  assert.deepEqual(marked.pain_onset, onset);
  assert.deepEqual(marked.pain_phases, []);
  assert.equal(togglePainPhase(marked, 'none').pain_onset, null);
  assert.equal(clearPostRecordingSymptoms(marked).pain_onset, null);
  assert.equal(bindRecordingSymptoms(marked, undefined, 'library').pain_onset, null);
  assert.equal(setPainOnset(marked, null).pain_onset, null);
});

test('onset validation and save snapshots prevent invalid times and mutations', () => {
  const onset = { video_id: 'video-a', time_s: 2.15, source: 'video_review' as const, reported_at: time };
  const marked = setPainOnset(newSymptoms(), onset);
  const frozen = snapshotSubmission({ symptoms: marked }, null);
  const edited = { symptoms: setPainOnset(marked, { ...onset, time_s: 4 }) };
  assert.equal(snapshotSubmission(edited, frozen).symptoms.pain_onset?.time_s, 2.15);
  for (const time_s of [-1, NaN, Infinity, 60.1]) assert.throws(() => setPainOnset(marked, { ...onset, time_s }), RangeError);
  assert.throws(() => setPainOnset(marked, { ...onset, video_id: '' }), RangeError);
  assert.throws(() => setPainOnset(marked, { ...onset, reported_at: '2026-11-07T09:00:00' }), RangeError);
});

test('explicit no-pain and unknown onset remain distinct and do not overwrite historical scores', () => {
  const symptoms = { ...setPainOnset(newSymptoms(), { video_id: 'video', time_s: 2, source: 'video_review', reported_at: time }), pain_during: 4 };
  const noPain = setPainOnsetResponse(symptoms, 'none');
  assert.equal(noPain.pain_onset, null);
  assert.deepEqual(noPain.pain_phases, ['none']);
  const unknown = setPainOnsetResponse(noPain, 'unknown');
  assert.equal(unknown.pain_onset, null);
  assert.deepEqual(unknown.pain_phases, []);
  assert.equal(unknown.pain_during, 4);
  assert.equal(symptoms.pain_onset?.time_s, 2);
});
