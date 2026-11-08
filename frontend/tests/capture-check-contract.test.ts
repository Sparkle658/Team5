import assert from 'node:assert/strict';
import test from 'node:test';
import { assertDirectionalCaptureResult } from '../src/lib/capture-check-contract.ts';

const expected = { requestId: 'attempt:1', side: 'right' as const, stage: 'comfortable' as const };
const ready = {
  request_id: expected.requestId, side: expected.side, stage: expected.stage,
  guidance_mode: 'directional', status: 'ready', guidance_code: 'ready',
  clipped_edges: [], framing_issue: null, framing_version: 'flexion-framing-v3', model_version: 'pose-v1',
  measurements: { arm_elevation_deg: 0, min_landmark_confidence: 0.9 }, limitations: ['motion_range_not_checked'],
};

test('directional checks preserve zero-angle readiness and one requested adjustment', () => {
  assert.doesNotThrow(() => assertDirectionalCaptureResult(ready, expected));
  for (const guidance_code of ['move_screen_left', 'move_screen_right', 'move_closer', 'move_farther']) {
    assert.doesNotThrow(() => assertDirectionalCaptureResult({ ...ready, status: 'adjust', guidance_code,
      clipped_edges: ['left'], framing_issue: 'boundary_clearance' }, expected));
  }
  assert.doesNotThrow(() => assertDirectionalCaptureResult({ ...ready, status: 'adjust',
    guidance_code: 'check_phone_height', framing_issue: 'vertical_alignment' }, expected));
});

test('a legacy or mismatched response cannot approve current directional preflight', () => {
  for (const changed of [{ guidance_mode: undefined }, { guidance_mode: 'basic' }, { request_id: 'previous-attempt' },
    { side: 'left' }, { stage: 'raised' }, { status: 'ready', guidance_code: 'move_farther' },
    { status: 'adjust', guidance_code: 'ready' }, { guidance_code: 'move_30cm' },
    { clipped_edges: ['right'] }, { framing_issue: 'off_center' },
    { clipped_edges: ['diagonal'] }, { clipped_edges: ['left', 'left'] },
    { measurements: { distance_cm: NaN } }, { limitations: null }]) {
    assert.throws(() => assertDirectionalCaptureResult({ ...ready, ...changed }, expected));
  }
  for (const missing of [null, undefined, [], 'ready']) assert.throws(() => assertDirectionalCaptureResult(missing, expected));
});
