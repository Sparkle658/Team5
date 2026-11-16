import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { awaitCaptureSpeech, type CaptureSpeechOptions } from '../src/lib/capture-speech.ts';

function nativeSpeech() {
  const calls: { text: string; options: CaptureSpeechOptions }[] = [];
  return { calls, speak: (text: string, options: CaptureSpeechOptions) => { calls.push({ text, options }); } };
}

test('a long guide waits past twelve seconds for native completion without advancing early', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const native = nativeSpeech();
  const text = '팔꿈치를 옆구리에 붙이고 손을 바깥으로 천천히 돌려 주세요. 반대 팔은 아래로 편하게 내리고 몸통은 정면으로 유지해 주세요. 시작 자세에서 잠시 멈춘 뒤 안내에 맞춰 동작을 진행합니다.';
  const operation = awaitCaptureSpeech(text, { speak: native.speak, signal: new AbortController().signal, voice: 'korean-voice' });
  let outcome = 'pending';
  const observed = operation.then(() => { outcome = 'done'; }, () => { outcome = 'failed'; });
  await nextTurn();
  assert.equal(native.calls.length, 1);
  assert.equal(native.calls[0].text, text);
  assert.equal(native.calls[0].options.language, 'ko-KR');
  assert.equal(native.calls[0].options.voice, 'korean-voice');
  assert.equal(native.calls[0].options.rate, 1);
  t.mock.timers.tick(25000);
  await nextTurn();
  assert.equal(outcome, 'pending');
  native.calls[0].options.onDone();
  await observed;
  assert.equal(outcome, 'done');
  t.mock.timers.tick(60000);
});

for (const { label, text, timeout } of [
  { label: 'short', text: '잠시 멈추세요.', timeout: 15000 },
  { label: 'very long', text: '긴 안내 '.repeat(100), timeout: 60000 },
]) {
  test(`${label} speech with no callback fails within a bounded deadline`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const native = nativeSpeech();
    const operation = awaitCaptureSpeech(text, { speak: native.speak, signal: new AbortController().signal });
    let settled = false;
    void operation.then(() => { settled = true; }, () => { settled = true; });
    const failure = assert.rejects(operation, /완료 응답을 받지 못했어요/);
    await nextTurn();
    t.mock.timers.tick(timeout - 1);
    await nextTurn();
    assert.equal(settled, false);
    t.mock.timers.tick(1);
    await failure;
    native.calls[0].options.onDone(); // A late callback cannot turn timeout into success.
    assert.equal(settled, true);
  });
}

for (const { event, message } of [
  { event: 'onStopped', message: /끝나기 전에 중단됐어요/ },
  { event: 'onError', message: /재생하지 못했어요/ },
] as const) {
  test(`native ${event} fails even if completion is reported later`, async () => {
    const native = nativeSpeech();
    const operation = awaitCaptureSpeech('팔을 올려 주세요.', { speak: native.speak, signal: new AbortController().signal });
    const failure = assert.rejects(operation, message);
    await nextTurn();
    native.calls[0].options[event]();
    native.calls[0].options.onDone();
    await failure;
  });
}

for (const timing of ['before', 'during', 'afterDone'] as const) {
  test(`cancellation ${timing} speech never advances the guide`, async () => {
    const native = nativeSpeech();
    const controller = new AbortController();
    if (timing === 'before') controller.abort();
    const operation = awaitCaptureSpeech('팔을 내려 주세요.', { speak: native.speak, signal: controller.signal });
    const failure = assert.rejects(operation, /음성 안내가 취소됐어요/);
    await nextTurn();
    if (timing === 'before') assert.equal(native.calls.length, 0);
    else {
      if (timing === 'afterDone') native.calls[0].options.onDone();
      controller.abort();
      native.calls[0].options.onDone();
    }
    await failure;
  });
}

test('a synchronous native failure uses the speech error message', async () => {
  await assert.rejects(awaitCaptureSpeech('시작합니다.', {
    speak: () => { throw new Error('native engine failed'); },
    signal: new AbortController().signal,
  }), /음성 안내를 재생하지 못했어요/);
});

test('explicit cancellation reasons are preserved before and during speech', async () => {
  for (const started of [false, true]) {
    const native = nativeSpeech();
    const controller = new AbortController();
    const reason = new Error('촬영 구도 확인 시간이 지났어요.');
    if (!started) controller.abort(reason);
    const operation = awaitCaptureSpeech('구도를 확인합니다.', { speak: native.speak, signal: controller.signal });
    const failure = assert.rejects(operation, error => error === reason);
    await nextTurn();
    if (started) controller.abort(reason);
    await failure;
  }
});
