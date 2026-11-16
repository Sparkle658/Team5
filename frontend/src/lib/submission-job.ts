import type { Capture } from './useCaptureAnalysis';
import type { Session, SessionInput } from './types';

export type SubmissionJob = {
  id: string; body: SessionInput; finalBody: SessionInput | null; capture: Capture | null;
  state: 'queued' | 'syncing' | 'failed' | 'saved'; error: string; attempts: number;
  retryAt: number; createdAt: string; record?: Session;
};

/** Freeze once, before POST. A response-loss retry must not change the payload. */
export function linkedSubmission(job: SubmissionJob): SessionInput {
  if (job.finalBody) return job.finalBody;
  if (job.capture && (!job.capture.video || !job.capture.analysis)) throw new Error('영상 연결을 준비하고 있어요.');
  const body = { ...job.body, video_id: job.capture?.video?.id ?? job.body.video_id,
    analysis_id: job.capture?.analysis?.id ?? job.body.analysis_id,
    setup: job.capture?.setup ?? job.body.setup };
  if (body.symptoms.pain_onset && body.symptoms.pain_onset.video_id !== body.video_id) {
    throw new Error('통증 시작점과 영상이 일치하지 않아요.');
  }
  return JSON.parse(JSON.stringify(body)) as SessionInput;
}

export async function processSubmissionJob(job: SubmissionJob, services: {
  transfer: (capture: Capture, checkpoint: (next: Capture) => Promise<void>) => Promise<Capture>;
  persist: (next: SubmissionJob) => Promise<void>;
  save: (body: SessionInput) => Promise<Session>;
}): Promise<SubmissionJob> {
  let current = job;
  const checkpoint = async (next: SubmissionJob) => { await services.persist(next); current = next; };
  if (!current.finalBody && current.capture) {
    const capture = await services.transfer(current.capture, async next => checkpoint({ ...current, capture: next }));
    await checkpoint({ ...current, capture });
  }
  await checkpoint({ ...current, finalBody: linkedSubmission(current) });
  const record = await services.save(current.finalBody!);
  await checkpoint({ ...current, state: 'saved', record, error: '', retryAt: 0 });
  return current;
}
