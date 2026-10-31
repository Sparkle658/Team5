import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { API_URL, errorMessage, getAnalysis, startAnalysis, uploadVideo } from './api';
import { preserveVideo } from './video-file';
import { createWriteQueue } from './recording-helpers';
import type { Analysis, Draft, LocalVideo, Setup, Side, Video } from './types';

type Asset = { uri: string; name: string; size?: number; mimeType?: string };
export type Capture = { file: LocalVideo; setup: Setup; video: Video | null; analysis: Analysis | null; requestId: string };
const KEY = 'team5-capture-analysis-v1';
// Serialize writes across leaving and reopening the original recording screen.
const enqueueWrite = createWriteQueue();

/** Data connection for the original RecordFlow; it does not replace navigation or screens. */
export function useCaptureAnalysis(paused = false, restoredDraft?: Draft | null) {
  const [capture, setCapture] = useState<Capture | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const current = useRef<Capture | null>(null);
  const mounted = useRef(false);
  const locked = useRef(false);
  const clearing = useRef(false);
  const restoreRef = useRef(restoredDraft);
  restoreRef.current = restoredDraft;
  const restorationReady = restoredDraft !== null;

  const persist = async (next: Capture) => {
    if (!mounted.current || clearing.current) return;
    current.current = next;
    setCapture(next);
    await enqueueWrite(() => AsyncStorage.setItem(KEY, JSON.stringify(next)));
  };

  useEffect(() => {
    if (!restorationReady) return;
    mounted.current = true;
    void enqueueWrite(async () => {}).then(() => AsyncStorage.getItem(KEY)).then(async value => {
      if (!mounted.current) return;
      if (!value) {
        // Preserve media from the older unified draft when no active capture exists.
        const previous = restoreRef.current;
        if (previous?.localVideo) await persist({
          file: previous.localVideo, video: previous.video, analysis: previous.analysis,
          setup: previous.setup, requestId: previous.analysisRequestId,
        });
        return;
      }
      const parsed = JSON.parse(value) as Capture;
      if (!parsed.file?.uri || !parsed.file.requestId || !parsed.requestId
        || !['left', 'right'].includes(parsed.setup?.side)
        || !['left', 'right'].includes(parsed.setup?.facing_direction)) throw new Error('초안 형식 오류');
      current.current = parsed;
      setCapture(parsed);
    }).catch(() => {
      if (mounted.current) setError('이전 촬영 정보를 불러오지 못했어요. 영상을 다시 선택해 주세요.');
    }).finally(() => { if (mounted.current) setReady(true); });
    return () => { mounted.current = false; };
  }, [restorationReady]);

  const run = async () => {
    let item = current.current;
    if (!item) return;
    // Retry must also durably retain the upload ID before any network request.
    await persist(item);
    if (!mounted.current) return;
    if (!item.video) {
      if (mounted.current) { setPhase('uploading'); setProgress(0); }
      const video = await uploadVideo(item.file, percent => {
        if (mounted.current) { setProgress(percent); setPhase(percent >= 100 ? 'validating' : 'uploading'); }
      });
      if (!mounted.current) return;
      item = { ...item, video };
      await persist(item);
    }
    if (mounted.current) setPhase('requesting');
    if (item.analysis?.status === 'failed') {
      item = { ...item, analysis: null, requestId: Crypto.randomUUID() };
    }
    // Retain exactly this request ID if the HTTP response is lost.
    await persist(item);
    if (!mounted.current) return;
    if (!item.analysis) {
      const analysis = await startAnalysis(item.video!.id, item.setup, item.requestId);
      await persist({ ...item, analysis });
    }
  };

  const perform = async (action: () => Promise<void>) => {
    if (locked.current || !ready || paused || clearing.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    try { await action(); return true; }
    catch (e) {
      if (mounted.current) setError(`${errorMessage(e)}\n서버 주소: ${API_URL}`);
      return false;
    } finally {
      locked.current = false;
      if (mounted.current) { setBusy(false); setPhase(''); }
    }
  };

  const select = (asset: Asset, side: Side, facing: Side, analyze = true, setup?: Setup) => perform(async () => {
    setPhase('preparing');
    const file = await preserveVideo(asset);
    if (!mounted.current) return;
    await persist({ file, video: null, analysis: null, requestId: Crypto.randomUUID(), setup: setup ?? {
      side, facing_direction: facing, reference_mode: 'none', lens_height_cm: null, distance_cm: null,
      tripod_used: false, side_view_confirmed: false, level_confirmed: false,
      lighting: '', clothing: '', notes: '',
    } });
    if (analyze) await run();
  });

  useEffect(() => {
    const id = capture?.analysis?.id;
    if (paused || !id || !['queued', 'processing'].includes(capture?.analysis?.status ?? '')) return;
    let disposed = false;
    let polling = false;
    const poll = async () => {
      if (disposed || polling || locked.current || AppState.currentState !== 'active') return;
      polling = true;
      try {
        const analysis = await getAnalysis(id);
        const item = current.current;
        if (!disposed && AppState.currentState === 'active' && item?.analysis?.id === id) {
          await persist({ ...item, analysis });
          if (mounted.current) setError('');
        }
      } catch (e) { if (!disposed && mounted.current) setError(errorMessage(e)); }
      finally { polling = false; }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void poll(); });
    return () => { disposed = true; clearInterval(timer); listener.remove(); };
  }, [capture?.analysis?.id, capture?.analysis?.status, paused]);

  const clear = async () => {
    if (locked.current || clearing.current) throw new Error('영상 처리가 끝난 뒤 다시 시도해 주세요.');
    clearing.current = true;
    try {
      await enqueueWrite(() => AsyncStorage.removeItem(KEY));
      current.current = null;
      if (mounted.current) { setCapture(null); setError(''); }
    } finally { clearing.current = false; }
  };

  const reanalyze = (setup: Setup) => perform(async () => {
    const item = current.current;
    if (!item) return;
    // Keep the original upload and all previous analysis records on the server.
    await persist({ ...item, setup, analysis: null, requestId: Crypto.randomUUID() });
    await run();
  });

  return { capture, ready, busy, phase, progress, error, select, clear, reanalyze, retry: () => perform(run) };
}
