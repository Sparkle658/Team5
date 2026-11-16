import { CAPTURE_PROTOCOL, FLEXION_MAX_REPETITIONS, EXTERNAL_ROTATION_REPETITIONS } from './capture-protocol.ts';

/** Preflight policy. These are framing heuristics, not diagnostic thresholds. */
export const FRAMING_POLICY = { intervalMs: 1000, timeoutMs: 30000, stableResults: 2, repeatCueMs: 5000, feedbackGapMs: 5000 } as const;
export type FramingStage = 'comfortable' | 'external_rotation' | 'front_abduction';
export type FramingAnswer = {
  status: 'ready' | 'adjust';
  guidance_code: string;
  clipped_edges?: ('left' | 'right' | 'top' | 'bottom')[];
  framing_issue?: 'boundary_clearance' | 'frame_too_large' | 'off_center' | 'frame_too_small' | 'vertical_alignment' | null;
};

export const FRAMING_CUES: Record<string, string> = {
  person_missing: '화면 안으로 들어와 주세요.',
  multiple_people: '측정하는 분만 화면에 남아 주세요.',
  landmarks_uncertain: '측정할 팔과 귀가 화면에 보이도록 해 주세요.',
  arm_near_boundary: '팔 주변에 여유가 부족해요. 휴대폰에서 조금 멀어지게 이동해 주세요.',
  body_near_boundary: '몸통 주변에 여유가 부족해요. 휴대폰에서 조금 멀어지게 이동해 주세요.',
  move_screen_left: '화면 기준 왼쪽으로 조금 이동해 주세요.',
  move_screen_right: '화면 기준 오른쪽으로 조금 이동해 주세요.',
  move_closer: '휴대폰 쪽으로 조금 가까이 와 주세요.',
  move_farther: '휴대폰에서 조금 멀어지게 이동해 주세요.',
  check_phone_height: '상체가 화면 위아래로 치우쳐 있어요. 휴대폰 높이를 어깨에 맞춰 주세요.',
  lower_arm: '차렷 자세로 팔을 내려 주세요.',
  raise_arm: '팔을 앞으로 편안한 범위까지 올려 주세요. 무리해서 올리지 마세요.',
};

const POSITION_CUES = new Set(['move_screen_left', 'move_screen_right', 'move_closer', 'move_farther', 'check_phone_height', 'arm_near_boundary', 'body_near_boundary']);

/** Explain only observed/estimated clearance, followed by one movement instruction. */
export function framingCue(answer: FramingAnswer): string | undefined {
  const cue = FRAMING_CUES[answer.guidance_code];
  const edges = Array.isArray(answer.clipped_edges) ? answer.clipped_edges : [];
  if (answer.guidance_code === 'move_screen_left' && edges.includes('right')) {
    return `화면 오른쪽 여유가 부족해요. ${cue}`;
  }
  if (answer.guidance_code === 'move_screen_right' && edges.includes('left')) {
    return `화면 왼쪽 여유가 부족해요. ${cue}`;
  }
  if (answer.guidance_code === 'move_closer') return `몸이 화면에서 작게 보여요. ${cue}`;
  if (answer.guidance_code === 'move_farther') {
    const edge = edges.includes('top') && edges.includes('bottom') ? '위아래'
      : edges.includes('top') ? '위쪽' : edges.includes('bottom') ? '아래쪽'
      : edges.includes('left') && edges.includes('right') ? '양옆'
      : edges.includes('left') ? '왼쪽' : edges.includes('right') ? '오른쪽' : null;
    return edge ? `화면 ${edge} 여유가 부족해요. ${cue}` : `팔과 몸통을 담을 여유가 부족해요. ${cue}`;
  }
  return cue;
}

export function assertLive(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('촬영 준비가 중단됐어요.');
}

export function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  assertLive(signal);
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason ?? new Error('촬영 준비가 중단됐어요.')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Races native operations that cannot be cancelled; their own cleanup must still run. */
export function guarded<T>(operation: Promise<T>, signal: AbortSignal, timeoutMs: number, message: string): Promise<T> {
  assertLive(signal);
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (error?: unknown, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(value as T);
    };
    const abort = () => done(signal.reason ?? new Error('촬영 준비가 중단됐어요.'));
    const timer = setTimeout(() => done(new Error(message)), timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    operation.then(value => done(undefined, value), error => done(error));
  });
}

/**
 * One in-flight inspection, two confirmations in a comfortable starting pose, and no
 * successful return after cancellation. The caller may switch to video only
 * after this promise resolves. Busy responses reset the confirmation streak.
 */
export async function confirmFraming(options: {
  signal: AbortSignal;
  side: 'left' | 'right';
  stage?: FramingStage;
  onInspectionStart?: () => void;
  inspect: (stage: FramingStage) => Promise<FramingAnswer | null>;
  speak: (text: string) => Promise<void>;
  now?: () => number;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}): Promise<void> {
  const { signal, inspect, speak } = options;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? waitFor;
  const lastCue = new Map<string, number>();
  let lastFeedback = -Infinity;
  let correction = '';
  let correctionStreak = 0;
  let nextInspection = 0;
  assertLive(signal);
  const stage = options.stage ?? 'comfortable';
  await speak(stage !== 'comfortable' ? '카메라를 정면으로 마주 보고 서 주세요. 양쪽 어깨와 팔꿈치, 손목이 보이게 해 주세요. 구도를 먼저 확인합니다.' : `화면 안에 옆으로 서서 ${options.side === 'left' ? '왼팔' : '오른팔'}이 카메라 쪽을 향하게 해 주세요. 팔은 편안하게 두세요. 구도를 먼저 확인합니다.`);
  assertLive(signal);
  // Initial positioning speech has its own bounded timeout. Give the image
  // checks a full window after that speech actually finishes.
  const deadline = now() + FRAMING_POLICY.timeoutMs;
  options.onInspectionStart?.();
  const live = () => {
    assertLive(signal);
    if (now() >= deadline) throw new Error('30초 동안 구도를 확인하지 못했어요. 휴대폰 위치와 조명을 확인한 뒤 다시 시도해 주세요.');
  };
  live();
  let stable = 0;
  while (stable < FRAMING_POLICY.stableResults) {
    if (nextInspection > now()) await wait(nextInspection - now(), signal);
    live();
    const answer = await inspect(stage);
    // Leave a full interval after the response; slow image processing cannot
    // make two HTTP request starts bunch together.
    nextInspection = now() + FRAMING_POLICY.intervalMs;
    live();
    if (answer?.status === 'ready' && answer.guidance_code === 'ready') {
      correction = '';
      correctionStreak = 0;
      stable += 1;
      continue;
    }
    stable = 0;
    if (!answer) {
      correction = '';
      correctionStreak = 0;
      continue; // Busy is never evidence of either readiness or movement direction.
    }
    const cue = stage !== 'comfortable' && answer.guidance_code === 'landmarks_uncertain'
      ? '양쪽 어깨와 팔꿈치, 손목이 화면에 보이도록 해 주세요.'
      : stage === 'external_rotation' && answer.guidance_code === 'check_phone_height'
        ? '휴대폰 높이를 팔꿈치 부근에 맞추고 상체가 화면 안에 들어오게 해 주세요.' : framingCue(answer);
    // Old raised/down requests remain supported by the server, but those angle
    // prompts cannot be applied to a comfortable-range recording.
    if (answer.status !== 'adjust' || !cue || ['lower_arm', 'raise_arm'].includes(answer.guidance_code)) {
      throw new Error('구도 검사 결과를 확인하지 못했어요. 다시 시도해 주세요.');
    }
    const movement = POSITION_CUES.has(answer.guidance_code);
    if (movement) {
      correctionStreak = correction === answer.guidance_code ? Math.min(FRAMING_POLICY.stableResults, correctionStreak + 1) : 1;
      correction = answer.guidance_code;
    } else {
      correction = '';
      correctionStreak = 0;
    }
    // Never enqueue a stale cue during the cooldown. A fresh, stable result is
    // needed when feedback becomes eligible; alternating directions stay silent.
    if ((!movement || correctionStreak >= FRAMING_POLICY.stableResults)
        && now() - lastFeedback >= FRAMING_POLICY.feedbackGapMs
        && now() - (lastCue.get(answer.guidance_code) ?? -Infinity) >= FRAMING_POLICY.repeatCueMs) {
      await speak(cue);
      live();
      lastCue.set(answer.guidance_code, now());
      lastFeedback = now();
    }
  }
  live();
}

/** Center crop matching the portrait 9:16 video viewport. */
export function portraitCrop(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width > height) {
    throw new Error('휴대폰을 세로로 고정한 뒤 다시 시작해 주세요.');
  }
  const cropWidth = Math.min(width, height * 9 / 16);
  const cropHeight = Math.min(height, width * 16 / 9);
  return { originX: Math.floor((width - cropWidth) / 2), originY: Math.floor((height - cropHeight) / 2), width: Math.floor(cropWidth), height: Math.floor(cropHeight) };
}

/** Cues describe the requested exercise; their count is never a measured result. */
export async function guideFlexionRepetitions(options: {
  signal: AbortSignal;
  waitForRecordedBaseline: () => Promise<void>;
  speak: (text: string) => Promise<void>;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}): Promise<void> {
  const { signal, speak } = options;
  const pause = options.wait ?? waitFor;
  await options.waitForRecordedBaseline();
  assertLive(signal);
  for (let i = 0; i < FLEXION_MAX_REPETITIONS; i++) {
    for (const cue of ['편안한 범위까지 앞으로 천천히 올려 주세요.', '천천히 내려 주세요.']) {
      assertLive(signal);
      await speak(cue);
      assertLive(signal);
      await pause(2500, signal);
    }
  }
  assertLive(signal);
}

/** A cancelled native operation may still create a cached file: dispose late results too. */
export async function guardedResource<T>(
  operation: Promise<T>, signal: AbortSignal, timeoutMs: number, message: string,
  dispose: (value: T) => void | Promise<void>,
): Promise<T> {
  let abandoned = false;
  const pending = operation.then(async value => {
    if (abandoned || signal.aborted) {
      await dispose(value);
      throw signal.reason ?? new Error(message);
    }
    return value;
  });
  try { return await guarded(pending, signal, timeoutMs, message); }
  catch (error) {
    abandoned = true;
    // Covers a result resolved just before the guard rejected; otherwise the
    // pending continuation above owns disposal. No image data is logged.
    void pending.then(dispose).catch(() => {});
    throw error;
  }
}

/** Uses the same recorded baseline and cancellation checks as flexion. */
export async function guideExternalRotationRepetitions(options: Parameters<typeof guideFlexionRepetitions>[0]): Promise<void> {
  const { signal, speak } = options;
  const pause = options.wait ?? waitFor;
  await options.waitForRecordedBaseline();
  assertLive(signal);
  for (let i = 0; i < EXTERNAL_ROTATION_REPETITIONS; i++) {
    for (const [text, ms] of [
      ['팔꿈치를 옆구리에 붙이고 손을 바깥으로 천천히 돌려 주세요.', 2000],
      ['가능한 지점에서 잠시 멈추세요.', 1000],
      ['처음 자세로 천천히 돌아오세요.', 2000],
    ] as const) {
      assertLive(signal);
      await speak(text);
      assertLive(signal);
      await pause(ms, signal);
    }
  }
}

export async function guideAbductionRepetitions(options: Parameters<typeof guideFlexionRepetitions>[0]): Promise<void> {
  const { signal, speak } = options;
  const pause = options.wait ?? waitFor;
  await options.waitForRecordedBaseline();
  assertLive(signal);
  for (let i = 0; i < CAPTURE_PROTOCOL.targetRepetitions; i++) {
    for (const text of ['팔을 옆으로 천천히 올려 주세요.', '팔을 옆으로 천천히 내려 주세요.']) {
      assertLive(signal);
      await speak(text);
      assertLive(signal);
      await pause(2500, signal);
    }
  }
}
