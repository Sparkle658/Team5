import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedSubmission, processSubmissionJob, type SubmissionJob } from '../src/lib/submission-job.ts';
import type { Session } from '../src/lib/types.ts';

function fixture(): SubmissionJob {
  return { id: 'save-one', body: { request_id: 'save-one', captured_at: '2026-11-08', movement_id: 'shoulder_flexion',
    setup: { side: 'right', facing_direction: 'right' }, symptoms: { pain_onset: null, notes: 'original' }, video_id: null, analysis_id: null },
    capture: { file: { requestId: 'upload-one' }, requestId: 'analysis-one', video: null, analysis: null },
    finalBody: null, state: 'queued', error: '', retryAt: 0, attempts: 0, createdAt: '2026-11-08' } as SubmissionJob;
}

test('record saves with queued analysis without polling its completion', async () => {
  const job = fixture();
  const checkpoints: SubmissionJob[] = [];
  const result = await processSubmissionJob(job, {
    transfer: async (capture, checkpoint) => {
      const next = { ...capture, video: { id: 'video' }, analysis: { id: 'analysis', status: 'queued' } } as typeof capture;
      await checkpoint(next); return next;
    },
    persist: async next => { checkpoints.push(next); },
    save: async body => {
      assert.equal(body.analysis_id, 'analysis');
      assert.equal(checkpoints.at(-1)?.finalBody, body);
      return { id: 'record' } as Session;
    },
  });
  assert.equal(result.state, 'saved');
  assert.equal(result.capture?.analysis?.status, 'queued');
  assert.equal(result.body.symptoms.notes, 'original');
});

test('checkpointed upload resumes without losing the stable analysis request id', async () => {
  const job = fixture();
  let latest = job;
  await assert.rejects(processSubmissionJob(job, {
    transfer: async (capture, checkpoint) => {
      await checkpoint({ ...capture, video: { id: 'video' } } as typeof capture);
      throw new Error('connection lost');
    }, persist: async next => { latest = next; }, save: async () => { throw new Error('unexpected save'); },
  }), /connection lost/);
  assert.equal(latest.capture?.video?.id, 'video');
  await processSubmissionJob(latest, {
    transfer: async capture => {
      assert.equal(capture.video?.id, 'video');
      assert.equal(capture.requestId, 'analysis-one');
      return { ...capture, analysis: { id: 'analysis', status: 'processing' } } as typeof capture;
    }, persist: async next => { latest = next; }, save: async () => ({ id: 'record' } as Session),
  });
  assert.equal(latest.state, 'saved');
});

test('lost save response retries exact frozen body without another upload or analysis', async () => {
  const job = fixture(); job.capture = null;
  let latest = job;
  let original: unknown;
  await assert.rejects(processSubmissionJob(job, {
    transfer: async () => { throw new Error('unexpected transfer'); }, persist: async next => { latest = next; },
    save: async body => { original = JSON.stringify(body); throw new Error('response lost'); },
  }), /response lost/);
  latest.body.symptoms.notes = 'later edit';
  latest.body.captured_at = '2026-11-09';
  await processSubmissionJob(latest, {
    transfer: async () => { throw new Error('unexpected transfer'); }, persist: async next => { latest = next; },
    save: async body => { assert.equal(JSON.stringify(body), original); return { id: 'record' } as Session; },
  });
  assert.equal(latest.state, 'saved');
});

test('disk failure before final payload is durable prevents server save', async () => {
  const job = fixture(); job.capture = null;
  let saves = 0;
  await assert.rejects(processSubmissionJob(job, {
    transfer: async () => { throw new Error('unexpected transfer'); },
    persist: async () => { throw new Error('disk full'); }, save: async () => { saves++; return {} as Session; },
  }), /disk full/);
  assert.equal(saves, 0);
});

test('pain onset cannot be attached to a different video', () => {
  const job = fixture(); job.capture = null; job.body.video_id = 'video-one';
  job.body.symptoms.pain_onset = { video_id: 'other', time_s: 1, source: 'video_review', reported_at: '2026-11-08' };
  assert.throws(() => linkedSubmission(job), /일치/);
});

test('a legacy pending payload remains byte-for-byte unchanged', () => {
  const job = fixture();
  job.finalBody = JSON.parse(JSON.stringify({ ...job.body, video_id: 'older', analysis_id: 'original' }));
  const frozen = JSON.stringify(job.finalBody);
  assert.equal(JSON.stringify(linkedSubmission(job)), frozen);
});

test('an unfrozen outbox record adopts the migrated capture setup without changing symptoms', () => {
  const job = fixture();
  job.body.setup.reference_mode = 'aruco_pair';
  job.capture = { ...job.capture!, setup: { ...job.body.setup, reference_mode: 'none' },
    video: { id: 'uploaded' }, analysis: { id: 'new-camera-analysis', status: 'queued' } } as NonNullable<SubmissionJob['capture']>;
  const body = linkedSubmission(job);
  assert.equal(body.setup.reference_mode, 'none');
  assert.equal(body.analysis_id, 'new-camera-analysis');
  assert.deepEqual(body.symptoms, job.body.symptoms);
  assert.equal(job.body.setup.reference_mode, 'aruco_pair');
});
