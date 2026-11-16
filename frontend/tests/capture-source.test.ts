import assert from 'node:assert/strict';
import test from 'node:test';
import { COMFORT_CAPTURE_PROTOCOL, RAISED_CAPTURE_PROTOCOL, baselineLabel, setupForCamera, setupForLibrary, setupForReanalysis, withoutCaptureProtocol } from '../src/lib/capture-source.ts';
import type { Setup } from '../src/lib/types.ts';

const original: Setup = { movement_id: 'shoulder_flexion', side: 'left', facing_direction: 'right', lens_height_cm: null, distance_cm: null, tripod_used: false, side_view_confirmed: false, level_confirmed: false, lighting: '', clothing: '', notes: '', reference_mode: 'none' };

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

test('reanalysis keeps measured recording conditions; gallery files carry none', () => {
  const recorded: Setup = { ...original, tripod_used: true, level_confirmed: true, side_view_confirmed: true, device_roll_deg: 0.8, device_roll_range_deg: 0.4 };
  const again = setupForReanalysis({ ...original, lighting: 'bright' }, recorded);
  assert.equal(again.lighting, 'bright');
  assert.equal(again.device_roll_deg, 0.8);
  assert.equal(again.tripod_used, true);
  assert.deepEqual(setupForReanalysis(original, original), original);
  const picked = setupForLibrary({ ...recorded, capture_protocol: COMFORT_CAPTURE_PROTOCOL });
  assert.equal(picked.device_roll_deg, undefined);
  assert.equal(picked.capture_protocol, undefined);
  assert.equal(picked.level_confirmed, false);
  assert.equal(picked.side_view_confirmed, false);
});

test('external rotation camera provenance cannot be inherited by a library file or manufactured by reanalysis', () => {
  const prepared = setupForCamera({ ...original, movement_id: 'shoulder_external_rotation', reference_mode: 'aruco_pair' });
  assert.equal(prepared.capture_protocol, undefined);
  assert.equal(prepared.reference_mode, 'none');
  assert.equal(prepared.camera_facing, 'back');
  assert.equal(prepared.video_mirrored, false);
  assert.equal(prepared.external_rotation_setup_confirmed, false);
  const recorded = { ...prepared, external_rotation_setup_confirmed: true };
  const picked = setupForLibrary(recorded);
  for (const key of ['camera_facing', 'video_mirrored', 'external_rotation_setup_confirmed'] as const) {
    assert.equal(picked[key], undefined);
    assert.equal(setupForReanalysis(recorded, picked)[key], undefined);
    assert.equal(setupForReanalysis(picked, recorded)[key], recorded[key]);
  }
  const flexion = setupForCamera({ ...recorded, movement_id: 'shoulder_flexion' });
  assert.equal(flexion.camera_facing, undefined);
  assert.equal(flexion.external_rotation_setup_confirmed, undefined);
  assert.equal(baselineLabel('upper-body-front-external-rotation-v1'), '외회전 시작 자세');
});

test('rear-camera defaults preserve older front-camera recordings and unknown library provenance', () => {
  const recorded: Setup = { ...original, movement_id: 'shoulder_external_rotation', capture_protocol: 'upper-body-front-external-rotation-v1', camera_facing: 'front', video_mirrored: true, external_rotation_setup_confirmed: true };
  const saved = JSON.stringify(recorded);
  const prepared = setupForCamera(recorded);
  assert.equal(prepared.camera_facing, 'back');
  assert.equal(prepared.video_mirrored, false);
  assert.equal(prepared.external_rotation_setup_confirmed, false);
  assert.equal(prepared.capture_protocol, undefined);

  const again = setupForReanalysis(prepared, recorded);
  const picked = setupForLibrary(recorded);
  const pickedAgain = setupForReanalysis(prepared, picked);
  for (const key of ['camera_facing', 'video_mirrored', 'external_rotation_setup_confirmed', 'capture_protocol'] as const) {
    assert.equal(again[key], recorded[key]);
    assert.equal(picked[key], undefined);
    assert.equal(pickedAgain[key], undefined);
  }
  assert.equal(JSON.stringify(recorded), saved);
});
