import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createRecordingBaseline, RecordingBaselineError } from '../src/lib/recording-baseline.ts';

test('slow native startup can pass twelve seconds without inventing recorded time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  const baseline = createRecordingBaseline({ signal: controller.signal });
  let complete = false;
  const observed = baseline.ready.then(() => { complete = true; });
  t.mock.timers.tick(20000);
  await nextTurn();
  assert.equal(complete, false);
  baseline.reportDuration(0.25);
  t.mock.timers.tick(2000);
  baseline.reportDuration(2.9);
  await nextTurn();
  assert.equal(complete, false);
  baseline.reportDuration(3);
  await observed;
  assert.equal(complete, true);
  controller.abort(new Error('recording ended'));
  t.mock.timers.tick(60000);
});

test('missing native progress fails instead of using a wall-clock baseline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const baseline = createRecordingBaseline({ signal: new AbortController().signal });
  const failure = assert.rejects(baseline.ready, error => error instanceof RecordingBaselineError && error.kind === 'missing_progress' && error.recordedSeconds === null);
  for (const value of [NaN, Infinity, -1]) baseline.reportDuration(value);
  t.mock.timers.tick(30000);
  await failure;
  baseline.reportDuration(4);
});

test('repeating zero duration is a stalled recorder, not a fresh startup on every event', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const baseline = createRecordingBaseline({ signal: new AbortController().signal });
  const failure = assert.rejects(baseline.ready, error => error instanceof RecordingBaselineError && error.kind === 'stalled' && error.recordedSeconds === 0);
  baseline.reportDuration(0);
  t.mock.timers.tick(11000);
  baseline.reportDuration(0);
  t.mock.timers.tick(1000);
  await failure;
});

test('only increasing native duration renews the progress deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const baseline = createRecordingBaseline({ signal: new AbortController().signal });
  const failure = assert.rejects(baseline.ready, error => error instanceof RecordingBaselineError && error.kind === 'stalled' && error.recordedSeconds === 1);
  baseline.reportDuration(0.5);
  t.mock.timers.tick(11000);
  baseline.reportDuration(1);
  t.mock.timers.tick(11000);
  baseline.reportDuration(0.75);
  baseline.reportDuration(1);
  baseline.reportDuration(NaN);
  t.mock.timers.tick(1000);
  await failure;
});

test('tiny progress cannot extend the wait without bound', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const baseline = createRecordingBaseline({ signal: new AbortController().signal });
  const failure = assert.rejects(baseline.ready, error => error instanceof RecordingBaselineError && error.kind === 'deadline');
  for (let step = 1; step <= 4; step += 1) {
    t.mock.timers.tick(10000);
    baseline.reportDuration(step / 10);
  }
  t.mock.timers.tick(5000);
  await failure;
});

for (const timing of ['before', 'during'] as const) {
  test(`cancellation ${timing} waiting retains its reason and ignores late native progress`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const controller = new AbortController();
    const reason = new Error('camera closed');
    if (timing === 'before') controller.abort(reason);
    const baseline = createRecordingBaseline({ signal: controller.signal });
    const failure = assert.rejects(baseline.ready, error => error === reason);
    if (timing === 'during') { baseline.reportDuration(1); controller.abort(reason); }
    baseline.reportDuration(3);
    await failure;
    t.mock.timers.tick(60000);
  });
}
