import assert from 'node:assert/strict';
import test from 'node:test';
import { newAnalysisSetup, preparePendingAnalysis } from '../src/lib/analysis-setup.ts';
import { setupForCamera, setupForLibrary, setupForReanalysis } from '../src/lib/capture-source.ts';
import type { Analysis, Setup } from '../src/lib/types.ts';

const oldSetup = { movement_id: 'shoulder_flexion', side: 'right', facing_direction: 'right',
  reference_mode: 'aruco_pair', capture_protocol: 'upper-body-side-comfort-v1',
  lens_height_cm: 130, distance_cm: 200, lighting: 'bright', clothing: 'fitted', notes: 'original',
  tripod_used: true, level_confirmed: true, side_view_confirmed: true } as Setup;

test('all new camera, library and reanalysis paths discard a restored acquisition option', () => {
  for (const setup of [newAnalysisSetup(oldSetup), setupForCamera(oldSetup), setupForLibrary(oldSetup), setupForReanalysis(oldSetup, oldSetup)]) {
    assert.equal(setup.reference_mode, 'none');
    assert.equal(setup.side, oldSetup.side);
    assert.equal(setup.notes, oldSetup.notes);
  }
  assert.equal(oldSetup.reference_mode, 'aruco_pair');
  assert.equal(setupForReanalysis(oldSetup, oldSetup).capture_protocol, oldSetup.capture_protocol);
});

test('an unsent restored request gets a new durable identity without changing its upload', () => {
  const capture = { setup: oldSetup, requestId: 'old-analysis-request', analysis: null, video: { id: 'same-video' } };
  let ids = 0;
  const migrated = preparePendingAnalysis(capture, () => { ids += 1; return 'new-analysis-request'; });
  assert.equal(migrated.setup.reference_mode, 'none');
  assert.equal(migrated.requestId, 'new-analysis-request');
  assert.equal(migrated.video, capture.video);
  assert.equal(preparePendingAnalysis(migrated, () => { ids += 1; return 'unexpected'; }), migrated);
  assert.equal(ids, 1);
  assert.equal(capture.requestId, 'old-analysis-request');
});

test('existing queued and completed analyses keep their original setup and request identity', () => {
  for (const status of ['queued', 'completed'] as const) {
    const capture = { setup: oldSetup, requestId: 'already-sent', analysis: { id: 'old-result', status } as Analysis };
    assert.equal(preparePendingAnalysis(capture, () => { throw new Error('must not replace a saved result'); }), capture);
  }
});
