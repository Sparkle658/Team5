import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, errorMessage, saveSession } from './api';
import { useAuth } from './auth';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent } from './auth-session';
import { memberWriteQueue } from './member-storage';
import { transferCapture } from './capture-transfer';
import { processSubmissionJob, type SubmissionJob } from './submission-job';
import type { Capture } from './useCaptureAnalysis';
import type { SessionInput } from './types';
import { recordDateLabel } from './record-date';
import { theme } from '../theme';

type Outbox = {
  ready: boolean; jobs: SubmissionJob[]; error: string;
  enqueue: (body: SessionInput, capture: Capture | null, frozen?: SessionInput | null) => Promise<void>;
  retry: (id: string) => Promise<void>;
  contains: (id: string) => boolean;
};
const Context = createContext<Outbox | null>(null);

/** Account-scoped durable jobs survive screen changes and resume after app restart. */
export function SubmissionOutboxProvider({ children }: PropsWithChildren) {
  const { scopeKey } = useAuth();
  const key = `team5-member-submission-outbox-v1.${scopeKey}`;
  const lease = useRef(getAuthLease()).current;
  const alive = useRef(true);
  const values = useRef<SubmissionJob[]>([]);
  const [jobs, setJobs] = useState<SubmissionJob[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const serial = memberWriteQueue(key);
  const active = () => alive.current && isAuthLeaseCurrent(lease);
  const update = (change: (previous: SubmissionJob[]) => SubmissionJob[]) => serial(async () => {
    assertAuthLease(lease);
    if (!alive.current) throw new Error('저장을 다시 시작하려면 로그인해 주세요.');
    const next = change(values.current);
    await AsyncStorage.setItem(key, JSON.stringify(next));
    assertAuthLease(lease);
    values.current = next;
    if (active()) setJobs(next);
  });
  const replace = (job: SubmissionJob) => update(previous => previous.map(item => item.id === job.id ? job : item));

  useEffect(() => {
    alive.current = true;
    void serial(async () => {
      const raw = await AsyncStorage.getItem(key);
      if (!active()) return;
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed) || parsed.some(job => !job?.id || job.id !== job.body?.request_id
          || !['queued', 'syncing', 'failed', 'saved'].includes(job.state) || !job.body.symptoms || !job.body.setup)) {
        throw new Error('기기에 보관된 기록을 읽지 못했어요.');
      }
      values.current = (parsed as SubmissionJob[]).map(job => job.state === 'syncing' ? { ...job, state: 'queued', retryAt: 0 } : job);
      setJobs(values.current);
      setReady(true);
    }).catch(reason => { if (active()) setError(errorMessage(reason)); });
    return () => { alive.current = false; };
  // Each authenticated account mounts its own provider.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    let disposed = false;
    let working = false;
    const run = async () => {
      if (disposed || working || !active() || AppState.currentState !== 'active') return;
      const job = values.current.find(item => (item.state === 'queued' || item.state === 'failed') && item.retryAt <= Date.now());
      if (!job) return;
      working = true;
      try {
        const next: SubmissionJob = { ...job, state: 'syncing', error: '', attempts: job.attempts + 1 };
        await replace(next);
        await processSubmissionJob(next, {
          transfer: (capture, checkpoint) => transferCapture(capture, { checkpoint }),
          persist: replace,
          save: body => { assertAuthLease(lease); return saveSession(body); },
        });
        if (active()) setError('');
      } catch (reason) {
        if (active()) {
          const latest = values.current.find(item => item.id === job.id) ?? job;
          const permanent = reason instanceof ApiError && [400, 403, 404, 409, 413, 415, 422].includes(reason.status);
          try {
            await replace({ ...latest, state: 'failed', error: errorMessage(reason),
              retryAt: permanent ? Number.MAX_SAFE_INTEGER : Date.now() + Math.min(300000, 5000 * 2 ** Math.min(latest.attempts, 6)) });
          } catch { setError('기록의 전송 상태를 보관하지 못했어요. 앱을 다시 열어 확인해 주세요.'); }
        }
      } finally { working = false; }
    };
    void run();
    const timer = setInterval(() => void run(), 2000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void run(); });
    return () => { disposed = true; clearInterval(timer); listener.remove(); };
  // State writes use refs; rerendering must not start a second job runner.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);

  const enqueue: Outbox['enqueue'] = async (body, capture, frozen = null) => {
    if (!ready) throw new Error('기기에 저장된 기록을 불러오고 있어요.');
    await update(previous => {
      if (previous.some(job => job.id === body.request_id)) return previous;
      const job: SubmissionJob = JSON.parse(JSON.stringify({ id: body.request_id, body, finalBody: frozen, capture,
        state: 'queued', error: '', attempts: 0, retryAt: 0, createdAt: new Date().toISOString() }));
      // Completed tombstones retain retry identities; videos remain in the local library.
      return [...previous, job];
    });
  };
  const retry = (id: string) => update(previous => previous.map(job => job.id === id && job.state === 'failed'
    ? { ...job, state: 'queued', retryAt: 0, error: '' } : job));
  return <Context.Provider value={{ ready, jobs, error, enqueue, retry, contains: id => jobs.some(job => job.id === id) }}>{children}</Context.Provider>;
}

export function useSubmissionOutbox() {
  const outbox = useContext(Context);
  if (!outbox) throw new Error('SubmissionOutboxProvider가 필요합니다.');
  return outbox;
}

export function PendingSubmissionNotice() {
  const { jobs, error, retry } = useSubmissionOutbox();
  const pending = jobs.filter(job => job.state !== 'saved');
  if (!pending.length && !error) return null;
  return <View style={styles.card}>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {pending.map(job => <View key={job.id} style={styles.item}>
      <Text style={styles.title}>{recordDateLabel(job.body.captured_at)} · 기기에 저장됨</Text>
      <Text style={styles.text}>{job.state === 'failed' ? job.error : '전송 중'}</Text>
      {job.state === 'failed' && <Pressable accessibilityRole="button" onPress={() => void retry(job.id).catch(() => {})} style={styles.button}><Text style={styles.link}>전송 다시 시도</Text></Pressable>}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: theme.space[16], margin: theme.space[16], borderRadius: theme.radius[16], backgroundColor: theme.surface.card, gap: theme.space[12] },
  item: { gap: theme.space[4] }, title: { color: theme.text.primary, fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600] },
  text: { color: theme.text.secondary, fontSize: theme.fontSize[13] }, error: { color: theme.feedback.error.color, fontSize: theme.fontSize[13] },
  button: { minHeight: 48, justifyContent: 'center' }, link: { color: theme.action.primary, fontSize: theme.fontSize[14] },
});
