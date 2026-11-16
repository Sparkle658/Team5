import { startAnalysis, uploadVideo } from './api';
import { assertAuthLease, getAuthLease } from './auth-session';
import type { Capture } from './useCaptureAnalysis';
import * as Crypto from 'expo-crypto';
import { preparePendingAnalysis } from './analysis-setup';

type Observer = { checkpoint: (capture: Capture) => Promise<void>; progress?: (phase: string, percent: number) => void };
type Transfer = { latest: Capture; observers: Set<Observer>; promise: Promise<Capture> };
const running = new Map<string, Transfer>();

/** A saved outbox job adopts an ongoing upload instead of sending the video twice. */
export async function transferCapture(capture: Capture, observer: Observer): Promise<Capture> {
  const lease = getAuthLease();
  const key = `${lease.generation}:${capture.file.requestId}:${capture.requestId}`;
  let transfer = running.get(key);
  if (!transfer) {
    transfer = { latest: capture, observers: new Set(), promise: Promise.resolve(capture) };
    running.set(key, transfer);
    const current = transfer;
    current.promise = Promise.resolve().then(async () => {
      const publish = async (next: Capture) => {
        assertAuthLease(lease);
        current.latest = next;
        for (const listener of [...current.observers]) await listener.checkpoint(next);
      };
      const progress = (phase: string, percent = 0) => {
        assertAuthLease(lease);
        current.observers.forEach(listener => listener.progress?.(phase, percent));
      };
      await publish(preparePendingAnalysis(current.latest, () => Crypto.randomUUID()));
      if (!current.latest.video) {
        progress('uploading');
        const video = await uploadVideo(current.latest.file, percent => progress(percent >= 100 ? 'validating' : 'uploading', percent));
        await publish({ ...current.latest, video });
      }
      if (!current.latest.analysis) {
        progress('requesting');
        const analysis = await startAnalysis(current.latest.video!.id, current.latest.setup, current.latest.requestId);
        await publish({ ...current.latest, analysis });
      }
      assertAuthLease(lease);
      return current.latest;
    }).finally(() => { if (running.get(key) === current) running.delete(key); });
    // A subscriber may still be writing its checkpoint when native I/O rejects.
    void current.promise.catch(() => {});
  }
  transfer.observers.add(observer);
  try {
    await observer.checkpoint(transfer.latest);
    return await transfer.promise;
  } finally { transfer.observers.delete(observer); }
}
