import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { API_URL, getSession, patchSession, startAnalysis } from './api';
import { assertAuthLease, getAuthLease } from './auth-session';
import { memberScope } from './auth-scope';
import { memberWriteQueue } from './member-storage';
import { processAnalysisRetry, type AnalysisRetryJob } from './analysis-retry-job';
import type { Session } from './types';

/** Retry identity and body survive leaving the detail screen or restarting the app. */
export async function retrySessionAnalysis(record: Session): Promise<Session> {
  const lease = getAuthLease();
  if (!lease.userId || !record.video_id || !record.analysis_id || record.analysis?.status !== 'failed') {
    throw new Error('재분석할 기록을 다시 확인해 주세요.');
  }
  const key = `team5-member-analysis-retries-v1.${memberScope(API_URL, lease.userId)}`;
  const entry = `${record.id}:${record.analysis_id}`;
  let result: Session | undefined;
  await memberWriteQueue(key)(async () => {
    assertAuthLease(lease);
    const raw = await AsyncStorage.getItem(key);
    assertAuthLease(lease);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('재분석 요청을 불러오지 못했어요.');
    const jobs = parsed as Record<string, AnalysisRetryJob>;
    let job = jobs[entry];
    if (!job) {
      // Same record/failure on another device gets the same idempotency identity.
      const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${lease.userId}:${entry}`);
      assertAuthLease(lease);
      job = JSON.parse(JSON.stringify({ sessionId: record.id, failedAnalysisId: record.analysis_id,
        videoId: record.video_id, setup: record.setup, requestId: `retry-${digest}`, analysisId: null }));
    }
    if (job.sessionId !== record.id || job.failedAnalysisId !== record.analysis_id || job.videoId !== record.video_id
        || typeof job.requestId !== 'string' || !job.setup || !(job.analysisId === null || typeof job.analysisId === 'string')) {
      throw new Error('재분석 요청과 기록이 일치하지 않아요.');
    }
    result = await processAnalysisRetry(job, {
      current: () => { assertAuthLease(lease); return getSession(record.id); },
      persist: async next => {
        assertAuthLease(lease);
        jobs[entry] = next;
        await AsyncStorage.setItem(key, JSON.stringify(jobs));
        assertAuthLease(lease);
      },
      start: (videoId, setup, requestId) => { assertAuthLease(lease); return startAnalysis(videoId, setup, requestId); },
      link: (sessionId, analysisId, setup) => { assertAuthLease(lease); return patchSession(sessionId, analysisId, setup); },
      renewRequestId: async previousId => {
        const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `camera-only:${previousId}`);
        assertAuthLease(lease);
        return `retry-${digest}`;
      },
    });
    assertAuthLease(lease);
  });
  if (!result) throw new Error('재분석 요청을 다시 확인해 주세요.');
  return result;
}
