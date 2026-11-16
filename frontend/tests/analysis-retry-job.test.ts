import assert from 'node:assert/strict';
import test from 'node:test';
import { processAnalysisRetry, type AnalysisRetryJob } from '../src/lib/analysis-retry-job.ts';
import type { Analysis, Session } from '../src/lib/types.ts';

const job = (): AnalysisRetryJob => ({ sessionId: 'record-1', failedAnalysisId: 'failed-1', videoId: 'video-1',
  setup: { side: 'right', facing_direction: 'right' } as AnalysisRetryJob['setup'], requestId: 'same-retry-id', analysisId: null });
const record = (): Session => ({ id: 'record-1', video_id: 'video-1', analysis_id: 'failed-1',
  analysis: { id: 'failed-1', status: 'failed' }, symptoms: { pain_onset: { video_id: 'video-1', time_s: 4.2 } } } as Session);
const analysis = { id: 'retry-1', video_id: 'video-1', status: 'queued' } as Analysis;

test('retry links the queued analysis immediately and retains symptoms/onset', async () => {
  const old = record();
  const writes: AnalysisRetryJob[] = [];
  const result = await processAnalysisRetry(job(), {
    current: async () => old,
    persist: async next => { writes.push(structuredClone(next)); },
    start: async (_video, _setup, id) => { assert.equal(writes[0].requestId, id); return analysis; },
    link: async (id, analysisId) => { assert.equal(id, old.id); return { ...old, analysis_id: analysisId, analysis }; },
  });
  assert.equal(result.analysis?.status, 'queued');
  assert.deepEqual(result.symptoms, old.symptoms);
  assert.equal(writes[1].analysisId, analysis.id);
});

test('lost start response reuses the durable original identity', async () => {
  let stored = job();
  const requests: string[] = [];
  let failed = false;
  const services = {
    current: async () => record(),
    persist: async (next: AnalysisRetryJob) => { stored = structuredClone(next); },
    start: async (_video: string, _setup: AnalysisRetryJob['setup'], id: string) => {
      requests.push(id);
      if (!failed) { failed = true; throw new Error('response lost'); }
      return analysis;
    },
    link: async (_id: string, analysisId: string) => ({ ...record(), analysis_id: analysisId, analysis }),
  };
  await assert.rejects(processAnalysisRetry(stored, services), /response lost/);
  const result = await processAnalysisRetry(stored, services);
  assert.deepEqual(requests, ['same-retry-id', 'same-retry-id']);
  assert.equal(result.analysis_id, analysis.id);
});

test('lost patch response is recovered without creating or linking twice', async () => {
  let server = record();
  let stored = job();
  let started = 0;
  let linked = 0;
  const services = {
    current: async () => server,
    persist: async (next: AnalysisRetryJob) => { stored = structuredClone(next); },
    start: async () => { started += 1; return analysis; },
    link: async () => { linked += 1; server = { ...server, analysis_id: analysis.id, analysis }; throw new Error('patch response lost'); },
  };
  await assert.rejects(processAnalysisRetry(stored, services), /patch response lost/);
  const recovered = await processAnalysisRetry(stored, services);
  assert.equal(recovered.analysis_id, analysis.id);
  assert.equal(started, 1);
  assert.equal(linked, 1);
});

test('storage failure prevents a new analysis request', async () => {
  let started = false;
  await assert.rejects(processAnalysisRetry(job(), {
    current: async () => record(),
    persist: async () => { throw new Error('disk full'); },
    start: async () => { started = true; return analysis; },
    link: async () => record(),
  }), /disk full/);
  assert.equal(started, false);
});

test('a newer connection discovered during retry is preserved', async () => {
  let reads = 0;
  let linked = false;
  const newer = { ...record(), analysis_id: 'newer-analysis' };
  const result = await processAnalysisRetry(job(), {
    current: async () => ++reads === 1 ? record() : newer,
    persist: async () => {},
    start: async () => analysis,
    link: async () => { linked = true; return record(); },
  });
  assert.equal(result.analysis_id, newer.analysis_id);
  assert.equal(linked, false);
});

test('a failed historical analysis is retried with a new identity and links the new setup', async () => {
  let stored: AnalysisRetryJob = { ...job(), setup: { ...job().setup, reference_mode: 'aruco_pair' } };
  const original = structuredClone(stored);
  let renewals = 0;
  let starts = 0;
  const services = {
    current: async () => record(),
    persist: async (next: AnalysisRetryJob) => { stored = structuredClone(next); },
    renewRequestId: async (oldId: string) => { renewals += 1; assert.equal(oldId, original.requestId); return 'new-camera-request'; },
    start: async (_video: string, setup: AnalysisRetryJob['setup'], id: string) => {
      assert.equal(stored.setup.reference_mode, 'none');
      assert.equal(setup.reference_mode, 'none');
      assert.equal(id, 'new-camera-request');
      if (++starts === 1) throw new Error('lost response');
      return analysis;
    },
    link: async (_sessionId: string, analysisId: string, setup: AnalysisRetryJob['setup']) => {
      assert.equal(setup.reference_mode, 'none');
      return { ...record(), setup, analysis_id: analysisId, analysis };
    },
  };
  await assert.rejects(processAnalysisRetry(stored, services), /lost response/);
  const result = await processAnalysisRetry(stored, services);
  assert.equal(result.setup.reference_mode, 'none');
  assert.deepEqual(result.symptoms, record().symptoms);
  assert.equal(renewals, 1);
  assert.equal(original.setup.reference_mode, 'aruco_pair');
});

test('a previously created historical analysis retains its setup when finishing a lost link response', async () => {
  const pending = { ...job(), setup: { ...job().setup, reference_mode: 'aruco_pair' as const }, analysisId: 'already-created' };
  await processAnalysisRetry(pending, {
    current: async () => record(), persist: async () => {},
    start: async () => { throw new Error('must not create another analysis'); },
    renewRequestId: async () => { throw new Error('must not rewrite sent work'); },
    link: async (_id, id, setup) => {
      assert.equal(id, 'already-created'); assert.equal(setup.reference_mode, 'aruco_pair');
      return { ...record(), setup, analysis_id: id };
    },
  });
});
