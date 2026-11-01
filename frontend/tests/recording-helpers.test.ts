// Source only: these tests were intentionally not run during implementation.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canEditRejectedSubmission,
  commitAfterWrite,
  containFrame,
  createWriteQueue,
  snapshotSubmission,
} from '../src/lib/recording-helpers.ts';

test('portrait camera frame stays inside a short viewport without crop', () => {
  assert.deepEqual(containFrame(400, 600, 9, 16), {
    x: 31.25, y: 0, width: 337.5, height: 600,
  });
  assert.deepEqual(containFrame(0, 600, 9, 16), {
    x: 0, y: 0, width: 0, height: 0,
  });
});

test('save retry retains original request and nested symptoms after editing draft', () => {
  const draft = { request_id: 'original', symptoms: { notes: 'first' } };
  const pending = snapshotSubmission(draft, null);
  draft.request_id = 'different';
  draft.symptoms.notes = 'edited';
  assert.deepEqual(snapshotSubmission(draft, pending), {
    request_id: 'original', symptoms: { notes: 'first' },
  });
  for (const status of [0, 409, 500, 502, 503]) {
    assert.equal(canEditRejectedSubmission(status), false);
  }
  assert.equal(canEditRejectedSubmission(422), true);
});

test('a slow earlier draft write cannot overwrite a later write, even after failure', async () => {
  const enqueue = createWriteQueue();
  const writes: string[] = [];
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const first = enqueue(async () => { await gate; writes.push('old'); });
  const failed = enqueue(async () => { throw new Error('disk full'); });
  const expectedFailure = assert.rejects(failed, /disk full/);
  const last = enqueue(async () => { writes.push('new'); });
  release();
  await Promise.all([first, expectedFailure, last]);
  assert.deepEqual(writes, ['old', 'new']);
});


test('server success followed by local reset failure keeps the idempotent retry body', async () => {
  const savedBody = { request_id: 'already-saved', symptoms: { notes: 'preserved' } };
  let memory: { request_id: string; pending: typeof savedBody | null } = { request_id: 'already-saved', pending: savedBody };
  const fresh = { request_id: 'new-request', pending: null };
  await assert.rejects(commitAfterWrite(
    fresh,
    async () => { throw new Error('disk full'); },
    value => { memory = value; },
  ), /disk full/);
  assert.equal(memory.request_id, 'already-saved');
  assert.deepEqual(snapshotSubmission({ request_id: 'other', symptoms: { notes: 'changed' } }, memory.pending), savedBody);
});
