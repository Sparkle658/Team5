import { assertLive, guarded } from './guided-capture.ts';

export type CaptureSpeechOptions = {
  language: string;
  voice?: string;
  rate: number;
  onDone: () => void;
  onStopped: () => void;
  onError: (error?: unknown) => void;
};

/** Only native completion advances the guide; native stop remains the caller's responsibility. */
export async function awaitCaptureSpeech(text: string, options: {
  speak: (text: string, options: CaptureSpeechOptions) => void;
  signal: AbortSignal;
  voice?: string;
}): Promise<void> {
  const { speak, signal, voice } = options;
  const timeoutMs = Math.min(60000, Math.max(15000, 5000 + Array.from(text.replace(/\s/g, '')).length * 350));
  try {
    assertLive(signal);
    // Start after the guard is attached, including when native speech throws synchronously.
    const utterance = Promise.resolve().then(() => {
      assertLive(signal);
      return new Promise<void>((resolve, reject) => {
        const failed = () => reject(new Error('음성 안내를 재생하지 못했어요. 소리 설정을 확인한 뒤 다시 시작해 주세요.'));
        try {
          speak(text, {
            language: 'ko-KR', voice, rate: 1,
            onDone: resolve,
            onStopped: () => reject(new Error('음성 안내가 끝나기 전에 중단됐어요. 다시 시작해 주세요.')),
            onError: failed,
          });
        } catch { failed(); }
      });
    });
    await guarded(utterance, signal, timeoutMs, '음성 안내의 완료 응답을 받지 못했어요. 다시 시작해 주세요.');
    assertLive(signal);
  } catch (error) {
    if (signal.aborted) {
      if (signal.reason instanceof Error && signal.reason.name !== 'AbortError') throw signal.reason;
      throw new Error('음성 안내가 취소됐어요. 다시 시작해 주세요.');
    }
    throw error;
  }
}
