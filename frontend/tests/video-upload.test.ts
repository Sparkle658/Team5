import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { uploadVideoTransport, VideoUploadError, VIDEO_UPLOAD_TIMEOUT_MS } from '../src/lib/video-upload.ts';

class FakeFormData {
  parts: [string, unknown][] = [];
  append(name: string, value: unknown) { this.parts.push([name, value]); }
}

class FakeRequest {
  timeout = 0;
  withCredentials = true;
  responseType = '';
  status = 0;
  responseText = '';
  method = '';
  url = '';
  async = false;
  headers: Record<string, string> = {};
  body: unknown;
  aborted = 0;
  sendError?: Error;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  upload: {
    onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null;
    onload: (() => void) | null;
  } = { onprogress: null, onload: null };
  open(method: string, url: string, async: boolean) { this.method = method; this.url = url; this.async = async; }
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  send(body: unknown) { if (this.sendError) throw this.sendError; this.body = body; }
  abort() { this.aborted += 1; this.onabort?.(); }
  respond(status: number, body: string) { this.status = status; this.responseText = body; this.onload?.(); }
  progress(loaded: number, total: number, lengthComputable = true) { this.upload.onprogress?.({ loaded, total, lengthComputable }); }
}

const file = { uri: 'file:///saved/capture.mp4', name: '오른팔.mp4', mimeType: 'video/mp4', requestId: 'saved-request-id' };
function fixture() {
  const xhr = new FakeRequest();
  const form = new FakeFormData();
  const controller = new AbortController();
  const progress: number[] = [];
  let created = 0;
  const start = () => uploadVideoTransport({ url: 'https://example.test/videos', file, token: 'test-token', signal: controller.signal, onProgress: value => progress.push(value) }, {
    createRequest: () => { created += 1; return xhr as unknown as XMLHttpRequest; },
    createFormData: () => form as unknown as FormData,
  });
  return { xhr, form, controller, progress, start, created: () => created };
}

function assertClean(xhr: FakeRequest) {
  assert.equal(xhr.onload, null);
  assert.equal(xhr.onerror, null);
  assert.equal(xhr.ontimeout, null);
  assert.equal(xhr.onabort, null);
  assert.equal(xhr.upload.onprogress, null);
  assert.equal(xhr.upload.onload, null);
}

test('multipart keeps the saved request identity and passes HTTP errors to its caller', async () => {
  const run = fixture();
  const operation = run.start();
  assert.equal(run.xhr.method, 'POST');
  assert.equal(run.xhr.url, 'https://example.test/videos');
  assert.equal(run.xhr.async, true);
  assert.equal(run.xhr.timeout, VIDEO_UPLOAD_TIMEOUT_MS);
  assert.equal(run.xhr.withCredentials, false);
  assert.equal(run.xhr.responseType, 'text');
  assert.deepEqual(run.xhr.headers, { Authorization: 'Bearer test-token' });
  assert.deepEqual(run.form.parts, [
    ['request_id', file.requestId], ['original_filename', file.name],
    ['file', { uri: file.uri, name: file.name, type: file.mimeType }],
  ]);
  assert.equal(run.xhr.body, run.form);
  run.xhr.respond(401, '{"detail":"expired"}');
  assert.deepEqual(await operation, { status: 401, body: '{"detail":"expired"}' });
  assertClean(run.xhr);
  run.controller.abort();
  assert.equal(run.xhr.aborted, 0);
});

test('100% upload remains pending beyond sixty seconds until the server responds', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = fixture();
  const operation = run.start();
  let outcome = 'pending';
  const observed = operation.then(value => { outcome = 'complete'; return value; }, error => { outcome = 'failed'; throw error; });
  run.xhr.progress(10, 0);
  run.xhr.progress(10, 100, false);
  run.xhr.progress(995, 1000);
  assert.deepEqual(run.progress, [99]);
  run.xhr.progress(1000, 1000);
  run.xhr.upload.onload?.();
  assert.deepEqual(run.progress, [99, 100]);
  t.mock.timers.tick(61000);
  await nextTurn();
  assert.equal(outcome, 'pending');
  assert.equal(run.xhr.aborted, 0);
  run.xhr.respond(201, '{"id":"video-1"}');
  assert.deepEqual(await observed, { status: 201, body: '{"id":"video-1"}' });
  assertClean(run.xhr);
  t.mock.timers.tick(VIDEO_UPLOAD_TIMEOUT_MS);
  assert.equal(run.xhr.aborted, 0);
});

test('the ten-minute wall deadline rejects and cancels even without a native timeout event', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = fixture();
  const operation = run.start();
  const failure = assert.rejects(operation, error => error instanceof VideoUploadError && error.kind === 'timeout' && !error.uploadComplete);
  t.mock.timers.tick(VIDEO_UPLOAD_TIMEOUT_MS - 1);
  assert.equal(run.xhr.aborted, 0);
  t.mock.timers.tick(1);
  await failure;
  assert.equal(run.xhr.aborted, 1);
  assertClean(run.xhr);
});

test('native timeout after upload identifies server-response waiting, not another upload', async () => {
  const run = fixture();
  const operation = run.start();
  const lateLoad = run.xhr.onload!;
  const failure = assert.rejects(operation, error => error instanceof VideoUploadError && error.kind === 'timeout' && error.uploadComplete && /서버의 영상 확인 응답/.test(error.message));
  run.xhr.progress(100, 100);
  run.xhr.ontimeout?.();
  await failure;
  lateLoad();
  assert.equal(run.xhr.aborted, 1);
  assertClean(run.xhr);
});

for (const complete of [false, true]) {
  test(`network failure preserves whether upload was complete (${complete})`, async () => {
    const run = fixture();
    const operation = run.start();
    const failure = assert.rejects(operation, error => error instanceof VideoUploadError && error.kind === 'network' && error.uploadComplete === complete);
    if (complete) run.xhr.upload.onload?.();
    run.xhr.onerror?.();
    await failure;
    assertClean(run.xhr);
  });
}

test('account cancellation keeps its reason and ignores late progress and response events', async () => {
  const run = fixture();
  const operation = run.start();
  const reason = new Error('account changed');
  const lateProgress = run.xhr.upload.onprogress!;
  const lateLoad = run.xhr.onload!;
  const failure = assert.rejects(operation, error => error === reason);
  run.controller.abort(reason);
  await failure;
  lateProgress({ loaded: 100, total: 100, lengthComputable: true });
  lateLoad();
  assert.deepEqual(run.progress, []);
  assert.equal(run.xhr.aborted, 1);
  assertClean(run.xhr);
});

test('an already-cancelled request never creates or sends native work', async () => {
  const run = fixture();
  const reason = new Error('signed out');
  run.controller.abort(reason);
  await assert.rejects(run.start(), error => error === reason);
  assert.equal(run.created(), 0);
});

test('synchronous send failure releases handlers and cancels the request', async () => {
  const run = fixture();
  const reason = new Error('cannot read local file');
  run.xhr.sendError = reason;
  await assert.rejects(run.start(), error => error === reason);
  assert.equal(run.xhr.aborted, 1);
  assertClean(run.xhr);
});

test('status zero cannot be accepted as an HTTP response', async () => {
  const run = fixture();
  const operation = run.start();
  const failure = assert.rejects(operation, error => error instanceof VideoUploadError && error.kind === 'network');
  run.xhr.respond(0, '');
  await failure;
  assertClean(run.xhr);
});
