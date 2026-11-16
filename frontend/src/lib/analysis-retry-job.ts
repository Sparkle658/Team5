import type { Analysis, Session, Setup } from './types';
import { hasRetiredReference, newAnalysisSetup } from './analysis-setup.ts';

export type AnalysisRetryJob = {
  sessionId: string; failedAnalysisId: string; videoId: string; setup: Setup;
  requestId: string; analysisId: string | null;
};

/** Preserve the failed record and onset; only replace its analysis connection. */
export async function processAnalysisRetry(job: AnalysisRetryJob, services: {
  current: () => Promise<Session>;
  persist: (job: AnalysisRetryJob) => Promise<void>;
  start: (videoId: string, setup: Setup, requestId: string) => Promise<Analysis>;
  link: (sessionId: string, analysisId: string, setup: Setup) => Promise<Session>;
  renewRequestId?: (previousId: string) => Promise<string>;
}): Promise<Session> {
  let current = await services.current();
  if (current.id !== job.sessionId || current.video_id !== job.videoId) throw new Error('기록의 영상을 다시 확인해 주세요.');
  // A prior response may have been lost, or a newer analysis linked elsewhere.
  if (current.analysis_id !== job.failedAnalysisId) return current;
  if (current.analysis?.status !== 'failed') return current;
  if (!job.analysisId && hasRetiredReference(job.setup)) {
    if (!services.renewRequestId) throw new Error('이전 분석 요청을 갱신할 수 없어요. 앱을 다시 열어 주세요.');
    job = { ...job, setup: newAnalysisSetup(job.setup), requestId: await services.renewRequestId(job.requestId) };
  }
  await services.persist(job);
  if (!job.analysisId) {
    const analysis = await services.start(job.videoId, job.setup, job.requestId);
    if (analysis.video_id !== job.videoId) throw new Error('재분석 영상이 기록과 일치하지 않아요.');
    job = { ...job, analysisId: analysis.id };
    await services.persist(job);
  }
  current = await services.current();
  if (current.video_id !== job.videoId || current.analysis_id !== job.failedAnalysisId) return current;
  if (!job.analysisId) throw new Error('재분석 요청을 다시 확인해 주세요.');
  return services.link(job.sessionId, job.analysisId, job.setup);
}
