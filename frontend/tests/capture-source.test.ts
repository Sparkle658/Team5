import assert from 'node:assert/strict';
import test from 'node:test';
import { COMFORT_CAPTURE_PROTOCOL, RAISED_CAPTURE_PROTOCOL, baselineLabel, setupForCamera, setupForReanalysis, withoutCaptureProtocol } from '../src/lib/capture-source.ts';
import type { Setup } from '../src/lib/types.ts';

const original: Setup = { movement_id: 'shoulder_flexion', side: 'left', facing_direction: 'right', lens_height_cm: null, distance_cm: null, tripod_used: false, side_view_confirmed: false, level_confirmed: false, lighting: '', clothing: '', notes: '' };

test('only new flexion camera files receive comfort protocol; gallery and abduction remain legacy', () => {
  const newFile = setupForCamera(original);
  assert.equal(newFile.capture_protocol, COMFORT_CAPTURE_PROTOCOL);
  assert.deepEqual(withoutCaptureProtocol(newFile), original);
  assert.equal(setupForCamera({ ...newFile, movement_id: 'shoulder_abduction' }).capture_protocol, undefined);
  assert.equal(original.capture_protocol, undefined);
});

test('editing conditions cannot reclassify a recorded file or frozen retry', () => {
  const raised: Setup = { ...original, capture_protocol: RAISED_CAPTURE_PROTOCOL };
  const frozenRetry = JSON.stringify({ request_id: 'old-retry', setup: original });
  assert.equal(setupForReanalysis(raised, original).capture_protocol, undefined);
  assert.equal(setupForReanalysis({ ...original, lighting: 'bright' }, raised).capture_protocol, RAISED_CAPTURE_PROTOCOL);
  assert.equal(JSON.stringify({ request_id: 'old-retry', setup: original }), frozenRetry);
  assert.notEqual(baselineLabel(raised.capture_protocol), baselineLabel(original.capture_protocol));
});


test('new comfort videos and existing raised videos never exchange their protocol', () => {
  const comfort = setupForCamera(original);
  const raised: Setup = { ...original, capture_protocol: RAISED_CAPTURE_PROTOCOL };
  assert.equal(setupForReanalysis(raised, comfort).capture_protocol, COMFORT_CAPTURE_PROTOCOL);
  assert.equal(setupForReanalysis(comfort, raised).capture_protocol, RAISED_CAPTURE_PROTOCOL);
  assert.equal(baselineLabel(comfort.capture_protocol), '편안한 시작 자세');
});
