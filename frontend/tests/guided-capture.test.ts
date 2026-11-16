import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmFraming, framingCue, FRAMING_CUES, FRAMING_POLICY, guardedResource, guideFlexionRepetitions, portraitCrop, type FramingAnswer, type FramingStage } from '../src/lib/guided-capture.ts';

const ready: FramingAnswer = { status: 'ready', guidance_code: 'ready' };
const adjust: FramingAnswer = { status: 'adjust', guidance_code: 'arm_near_boundary' };
function clock() {
  let time = 0;
  return { now: () => time, wait: async (ms: number) => { time += ms; }, advance: (ms: number) => { time += ms; } };
}

test('one comfortable pose requires two consecutive valid results; busy/adjust reset the streak', async () => {
  const timer = clock();
  const stages: FramingStage[] = [];
  const starts: number[] = [];
  const answers = [ready, null, ready, adjust, ready, ready];
  let active = 0;
  await confirmFraming({
    signal: new AbortController().signal, side: 'left', ...timer,
    speak: async () => {},
    inspect: async stage => {
      assert.equal(active++, 0);
      stages.push(stage); starts.push(timer.now());
      timer.advance(stages.length % 2 ? 1700 : 100);
      active--;
      return answers.shift()!;
    },
  });
  assert.deepEqual(stages, Array(6).fill('comfortable'));
  assert.ok(starts.slice(1).every((value, index) => value - starts[index] >= 1000));
});

test('same confirmed warning is not spoken twice within five seconds', async () => {
  const timer = clock();
  const warningAt: number[] = [];
  let n = 0;
  await confirmFraming({ signal: new AbortController().signal, side: 'right', ...timer,
    speak: async text => { if (text === FRAMING_CUES.arm_near_boundary) warningAt.push(timer.now()); },
    inspect: async () => ++n <= 12 ? adjust : ready,
  });
  assert.deepEqual(warningAt, [1000, 6000, 11000]);
});

test('clipped edge explanations retain only one movement and unambiguous phone distance wording', () => {
  const cue = (guidance_code: string, clipped_edges: FramingAnswer['clipped_edges'] = []) => framingCue({ status: 'adjust', guidance_code, clipped_edges })!;
  assert.equal(cue('move_screen_left', ['right']), '화면 오른쪽 여유가 부족해요. 화면 기준 왼쪽으로 조금 이동해 주세요.');
  assert.equal(cue('move_screen_right', ['left']), '화면 왼쪽 여유가 부족해요. 화면 기준 오른쪽으로 조금 이동해 주세요.');
  assert.equal(cue('move_screen_left'), FRAMING_CUES.move_screen_left);
  assert.equal(cue('move_screen_right'), FRAMING_CUES.move_screen_right);
  assert.equal(cue('move_closer'), '몸이 화면에서 작게 보여요. 휴대폰 쪽으로 조금 가까이 와 주세요.');
  for (const edges of [[], ['left'], ['right'], ['top'], ['bottom'], ['left', 'right'], ['top', 'bottom']] as FramingAnswer['clipped_edges'][]) {
    const text = cue('move_farther', edges);
    assert.match(text, /휴대폰에서 조금 멀어지게 이동해 주세요\.$/);
    assert.equal(text.match(/이동해 주세요/g)?.length, 1);
    assert.doesNotMatch(text, /앞으로|뒤로|한 발|센티|cm/);
  }
  assert.match(cue('move_farther', ['top']), /화면 위쪽 여유/);
  assert.match(cue('move_farther', ['bottom']), /화면 아래쪽 여유/);
  for (const code of ['arm_near_boundary', 'body_near_boundary']) {
    assert.match(cue(code), /휴대폰에서 조금 멀어지게/);
    assert.doesNotMatch(cue(code), /뒤로|앞으로/);
  }
  assert.equal(FRAMING_CUES.landmarks_uncertain, '측정할 팔과 귀가 화면에 보이도록 해 주세요.');
  assert.equal(cue('check_phone_height'), '상체가 화면 위아래로 치우쳐 있어요. 휴대폰 높이를 어깨에 맞춰 주세요.');
});

test('phone height adjustment needs two confirmations and does not queue a conflicting distance cue', async () => {
  const timer = clock();
  const spoken: string[] = [];
  const height: FramingAnswer = { status: 'adjust', guidance_code: 'check_phone_height', framing_issue: 'vertical_alignment' };
  const closer: FramingAnswer = { status: 'adjust', guidance_code: 'move_closer', framing_issue: 'frame_too_small' };
  const answers = [height, null, height, height, closer, closer, ready, ready];
  await confirmFraming({ signal: new AbortController().signal, side: 'right', ...timer,
    speak: async text => { spoken.push(text); }, inspect: async () => answers.shift()!,
  });
  assert.equal(spoken.length, 2);
  assert.equal(spoken[1], FRAMING_CUES.check_phone_height);
  assert.ok(spoken.every(text => !text.includes('휴대폰 쪽으로')));
});

test('alternating directions never cause alternating movement commands', async () => {
  const timer = clock();
  const spoken: string[] = [];
  const answers: FramingAnswer[] = Array.from({ length: 8 }, (_, i) => ({ status: 'adjust', guidance_code: i % 2 ? 'move_screen_right' : 'move_screen_left' }));
  answers.push(ready, ready);
  await confirmFraming({ signal: new AbortController().signal, side: 'left', ...timer,
    speak: async text => { spoken.push(text); }, inspect: async () => answers.shift()!,
  });
  assert.equal(spoken.length, 1); // Initial positioning only; no inferred direction is stable.
});

test('busy, uncertainty and readiness break a movement confirmation streak', async () => {
  const left: FramingAnswer = { status: 'adjust', guidance_code: 'move_screen_left' };
  for (const interruption of [null, { status: 'adjust', guidance_code: 'landmarks_uncertain' }, ready] as (FramingAnswer | null)[]) {
    const timer = clock();
    const spoken: string[] = [];
    const answers = [left, interruption, left, ready, ready];
    await confirmFraming({ signal: new AbortController().signal, side: 'right', ...timer,
      speak: async text => { spoken.push(text); }, inspect: async () => answers.shift()!,
    });
    assert.ok(spoken.every(text => !text.includes('화면 기준 왼쪽')));
  }
});

test('different feedback waits five seconds after actual speech finishes and never overlaps inspection', async () => {
  const timer = clock();
  const movementAt: number[] = [];
  let speaking = false;
  const left: FramingAnswer = { status: 'adjust', guidance_code: 'move_screen_left' };
  const right: FramingAnswer = { status: 'adjust', guidance_code: 'move_screen_right' };
  const answers = [left, left, ...Array(6).fill(right), ready, ready];
  await confirmFraming({ signal: new AbortController().signal, side: 'left', ...timer,
    speak: async text => {
      assert.equal(speaking, false);
      speaking = true;
      if (text.startsWith('화면 기준')) { movementAt.push(timer.now()); timer.advance(2000); }
      await Promise.resolve();
      speaking = false;
    },
    inspect: async () => { assert.equal(speaking, false); return answers.shift()!; },
  });
  assert.deepEqual(movementAt, [1000, 8000]);
});

test('suppressed directions are never queued for playback after framing becomes ready', async () => {
  const timer = clock();
  const spoken: string[] = [];
  const left: FramingAnswer = { status: 'adjust', guidance_code: 'move_screen_left' };
  const closer: FramingAnswer = { status: 'adjust', guidance_code: 'move_closer' };
  const answers = [left, left, closer, closer, ready, ready];
  await confirmFraming({ signal: new AbortController().signal, side: 'left', ...timer,
    speak: async text => { spoken.push(text); }, inspect: async () => answers.shift()!,
  });
  assert.equal(spoken.length, 2);
  assert.equal(spoken[1], FRAMING_CUES.move_screen_left);
});

test('late confirmed movement after cancellation cannot speak or start recording', async () => {
  const controller = new AbortController();
  const timer = clock();
  const spoken: string[] = [];
  let checks = 0;
  await assert.rejects(confirmFraming({ signal: controller.signal, side: 'left', ...timer,
    speak: async text => { spoken.push(text); },
    inspect: async () => {
      if (++checks === 2) controller.abort(new Error('closed'));
      return { status: 'adjust', guidance_code: 'move_farther', clipped_edges: ['top'] };
    },
  }), /closed/);
  assert.equal(spoken.length, 1);
});

test('clear framing needs only two resting photos and never asks for a raised pose', async () => {
  const stages: FramingStage[] = [];
  const spoken: string[] = [];
  const timer = clock();
  await confirmFraming({ signal: new AbortController().signal, side: 'left', ...timer,
    speak: async text => { spoken.push(text); },
    inspect: async stage => { stages.push(stage); return ready; },
  });
  assert.deepEqual(stages, ['comfortable', 'comfortable']);
  assert.equal(spoken.length, 1);
  assert.match(spoken[0], /편안하게 두세요/);
  assert.doesNotMatch(spoken[0], /올려|35|90|어깨 높이/);
});

test('legacy angle prompts cannot force a comfortable recording to reach a height', async () => {
  for (const guidance_code of ['raise_arm', 'lower_arm']) {
    const spoken: string[] = [];
    await assert.rejects(confirmFraming({ signal: new AbortController().signal, side: 'left',
      speak: async text => { spoken.push(text); },
      inspect: async () => ({ status: 'adjust', guidance_code }),
    }), /구도 검사 결과/);
    assert.equal(spoken.length, 1);
  }
});

test('late ready response after exit/background cannot complete preflight or advance pose', async () => {
  const controller = new AbortController();
  const timer = clock();
  const stages: FramingStage[] = [];
  let release: (value: FramingAnswer) => void = () => {};
  const response = new Promise<FramingAnswer>(resolve => { release = resolve; });
  const operation = confirmFraming({ signal: controller.signal, side: 'left', ...timer,
    speak: async () => {}, inspect: async stage => { stages.push(stage); return response; },
  });
  await Promise.resolve();
  controller.abort(new Error('closed'));
  release(ready);
  await assert.rejects(operation, /closed/);
  assert.deepEqual(stages, ['comfortable']);
});

test('uncertain framing times out instead of accepting latest partial confirmation', async () => {
  const timer = clock();
  await assert.rejects(confirmFraming({ signal: new AbortController().signal, side: 'right', ...timer,
    speak: async () => {}, inspect: async () => { timer.advance(11000); return adjust; },
  }), /30초/);
});

test('initial positioning speech finishes before the framing deadline and native timer start', async () => {
  const timer = clock();
  let inspectionStarted = false;
  let inspections = 0;
  await confirmFraming({ signal: new AbortController().signal, side: 'right', stage: 'external_rotation', ...timer,
    speak: async () => {
      assert.equal(inspectionStarted, false);
      timer.advance(FRAMING_POLICY.timeoutMs + 1000);
    },
    onInspectionStart: () => { inspectionStarted = true; },
    inspect: async () => {
      assert.equal(inspectionStarted, true);
      inspections += 1;
      return ready;
    },
  });
  assert.equal(inspections, FRAMING_POLICY.stableResults);
});

test('cancellation during initial speech never starts the framing timer or image checks', async () => {
  const controller = new AbortController();
  await assert.rejects(confirmFraming({ signal: controller.signal, side: 'left',
    speak: async () => { controller.abort(new Error('closed during introduction')); },
    onInspectionStart: () => { assert.fail('framing timer must not start'); },
    inspect: async () => { assert.fail('image check must not start'); return ready; },
  }), /closed during introduction/);
});

test('speech failure and unknown guidance prevent camera-mode transition', async () => {
  await assert.rejects(confirmFraming({ signal: new AbortController().signal, side: 'left',
    speak: async () => { throw new Error('no speech'); }, inspect: async () => ready,
  }), /no speech/);
  await assert.rejects(confirmFraming({ signal: new AbortController().signal, side: 'left',
    speak: async () => {}, inspect: async () => ({ status: 'adjust', guidance_code: 'future_unknown_code' }),
  }), /구도 검사 결과/);
});

test('movement cues wait for native recorded baseline, then stop after three comfortable raise/lower cycles', async () => {
  const spoken: string[] = [];
  let release: () => void = () => {};
  const baseline = new Promise<void>(resolve => { release = resolve; });
  const operation = guideFlexionRepetitions({ signal: new AbortController().signal,
    waitForRecordedBaseline: () => baseline, speak: async text => { spoken.push(text); }, wait: async () => {},
  });
  await Promise.resolve();
  assert.deepEqual(spoken, []);
  release(); await operation;
  assert.deepEqual(spoken, Array.from({ length: 3 }, () => ['편안한 범위까지 앞으로 천천히 올려 주세요.', '천천히 내려 주세요.']).flat());
});

test('cancelling mid-cue never completes the requested movement sequence', async () => {
  const controller = new AbortController();
  const spoken: string[] = [];
  await assert.rejects(guideFlexionRepetitions({ signal: controller.signal,
    waitForRecordedBaseline: async () => {},
    speak: async text => { spoken.push(text); controller.abort(new Error('stopped')); }, wait: async () => {},
  }), /stopped/);
  assert.deepEqual(spoken, ['편안한 범위까지 앞으로 천천히 올려 주세요.']);
});

test('portrait crop uses the center 9:16 image and refuses landscape input', () => {
  assert.deepEqual(portraitCrop(768, 1024), { originX: 96, originY: 0, width: 576, height: 1024 });
  assert.deepEqual(portraitCrop(576, 1024), { originX: 0, originY: 0, width: 576, height: 1024 });
  assert.throws(() => portraitCrop(1024, 768), /세로/);
});


test('a native photo created after cancellation is disposed exactly once', async () => {
  const controller = new AbortController();
  const disposed: string[] = [];
  let release: (uri: string) => void = () => {};
  const native = new Promise<string>(resolve => { release = resolve; });
  const operation = guardedResource(native, controller.signal, 5000, 'photo timeout', value => { disposed.push(value); });
  controller.abort(new Error('closed'));
  await assert.rejects(operation, /closed/);
  release('private-cache.jpg');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(disposed, ['private-cache.jpg']);
});

test('a native image completed after timeout is disposed and never accepted', async () => {
  const controller = new AbortController();
  const disposed: string[] = [];
  let release: (uri: string) => void = () => {};
  const native = new Promise<string>(resolve => { release = resolve; });
  const operation = guardedResource(native, controller.signal, 1, 'photo timeout', value => { disposed.push(value); });
  await assert.rejects(operation, /photo timeout/);
  release('late-cache.jpg');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(disposed, ['late-cache.jpg']);
});

test('external rotation uses front framing and retains the two-confirmation requirement', async () => {
  const stages: FramingStage[] = [];
  const spoken: string[] = [];
  const answers: FramingAnswer[] = [{ status: 'adjust', guidance_code: 'landmarks_uncertain' }, ready, ready];
  await confirmFraming({ signal: new AbortController().signal, side: 'right', stage: 'external_rotation', ...clock(),
    inspect: async stage => { stages.push(stage); return answers.shift()!; },
    speak: async text => { spoken.push(text); },
  });
  assert.deepEqual(stages, ['external_rotation', 'external_rotation', 'external_rotation']);
  assert.match(spoken[0], /정면/);
  assert.match(spoken[1], /양쪽 어깨와 팔꿈치, 손목/);
  assert.ok(spoken.every(text => !text.includes('옆으로 서서')));
});

test('external rotation records baseline first and guides exactly three outward-hold-return cycles', async () => {
  const { guideExternalRotationRepetitions } = await import('../src/lib/guided-capture.ts');
  const events: string[] = [];
  await guideExternalRotationRepetitions({ signal: new AbortController().signal,
    waitForRecordedBaseline: async () => { events.push('baseline'); },
    speak: async text => { events.push(text); }, wait: async () => {},
  });
  assert.equal(events[0], 'baseline');
  assert.equal(events.length, 10);
  assert.equal(events.filter(text => text.includes('바깥으로')).length, 3);
  assert.equal(events.filter(text => text.includes('돌아오세요')).length, 3);
});

test('abduction uses three cycles like the other movements', async () => {
  const { guideAbductionRepetitions } = await import('../src/lib/guided-capture.ts');
  const spoken: string[] = [];
  await guideAbductionRepetitions({ signal: new AbortController().signal, waitForRecordedBaseline: async () => {},
    speak: async text => { spoken.push(text); }, wait: async () => {},
  });
  assert.equal(spoken.filter(text => text.includes('올려')).length, 3);
  assert.equal(spoken.filter(text => text.includes('내려')).length, 3);
});
