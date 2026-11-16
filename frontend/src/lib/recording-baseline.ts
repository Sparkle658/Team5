import { CAPTURE_PROTOCOL } from './capture-protocol.ts';

export const RECORDING_BASELINE_POLICY = {
  startupTimeoutMs: 30000,
  stalledTimeoutMs: 12000,
  maximumWaitMs: 45000,
} as const;

type FailureKind = 'missing_progress' | 'stalled' | 'deadline';
export class RecordingBaselineError extends Error {
  readonly kind: FailureKind;
  readonly recordedSeconds: number | null;

  constructor(kind: FailureKind, recordedSeconds: number | null) {
    super(kind === 'missing_progress'
      ? '카메라에서 녹화 진행 정보를 받지 못했어요. 다시 시작해 주세요. 같은 문제가 반복되면 앱 또는 Expo Go를 업데이트해 주세요.'
      : kind === 'stalled'
        ? '녹화 시간이 늘어나지 않아 촬영을 중단했어요. 카메라를 다시 시작해 주세요.'
        : '영상의 시작 구간을 확보하지 못해 촬영을 중단했어요. 다시 시도해 주세요.');
    this.name = 'RecordingBaselineError';
    this.kind = kind;
    this.recordedSeconds = recordedSeconds;
  }
}

/** Wall time only detects a missing/stalled recorder. Only native media duration
 * can establish the baseline and release movement cues. */
export function createRecordingBaseline({ signal }: {
  signal: AbortSignal;
}): { ready: Promise<void>; reportDuration: (duration: number) => void } {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const ready = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  let settled = false;
  let duration: number | null = null;
  let progressTimer: ReturnType<typeof setTimeout> | undefined;
  let maximumTimer: ReturnType<typeof setTimeout> | undefined;
  const finish = (error?: unknown) => {
    if (settled) return;
    settled = true;
    clearTimeout(progressTimer);
    clearTimeout(maximumTimer);
    signal.removeEventListener('abort', cancel);
    if (error !== undefined) reject(error); else resolve();
  };
  const cancel = () => finish(signal.reason ?? new Error('촬영이 중단됐어요.'));
  const reportDuration = (next: number) => {
    if (settled || !Number.isFinite(next) || next < 0 || (duration !== null && next <= duration)) return;
    if (signal.aborted) { cancel(); return; }
    duration = next;
    if (duration >= CAPTURE_PROTOCOL.baselineSeconds) { finish(); return; }
    clearTimeout(progressTimer);
    // Duplicate, regressing or invalid events cannot keep a stuck recorder alive.
    progressTimer = setTimeout(() => finish(new RecordingBaselineError('stalled', duration)), RECORDING_BASELINE_POLICY.stalledTimeoutMs);
  };
  if (signal.aborted) cancel();
  else {
    signal.addEventListener('abort', cancel, { once: true });
    progressTimer = setTimeout(() => finish(new RecordingBaselineError('missing_progress', duration)), RECORDING_BASELINE_POLICY.startupTimeoutMs);
    maximumTimer = setTimeout(() => finish(new RecordingBaselineError('deadline', duration)), RECORDING_BASELINE_POLICY.maximumWaitMs);
  }
  return { ready, reportDuration };
}
