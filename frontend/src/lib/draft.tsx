import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { commitAfterWrite } from './recording-helpers';
import { useAuth } from './auth';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent } from './auth-session';
import { memberWriteQueue } from './member-storage';
import type { Draft } from './types';

export function newDraft(): Draft {
  return {
    requestId: Crypto.randomUUID(),
    capturedAt: new Date().toISOString(),
    captureFileRequestId: null,
    setup: {
      movement_id: 'shoulder_flexion',
      side: 'right',
      facing_direction: 'right',
      reference_mode: 'none',
      lens_height_cm: null,
      distance_cm: null,
      tripod_used: false,
      side_view_confirmed: false,
      level_confirmed: false,
      lighting: '',
      clothing: '',
      notes: '',
    },
    symptoms: {
      pain_before: null,
      pain_during: null,
      pain_regions: [],
      group_pain: {},
      neck_pain: null,
      arm_tingling: null,
      situations: [],
      treatments: [],
      exercise: '',
      notes: '',
    },
    localVideo: null,
    video: null,
    analysis: null,
    analysisRequestId: Crypto.randomUUID(),
    step: 1,
    pendingSave: null,
  };
}

type DraftChange = Partial<Draft> | ((current: Draft) => Partial<Draft>);
type Value = {
  draft: Draft;
  ready: boolean;
  storageError: string;
  update: (change: DraftChange) => void;
  persist: (change: DraftChange) => Promise<void>;
  reset: () => Promise<void>;
};
const Context = createContext<Value | null>(null);

export function DraftProvider({ children }: PropsWithChildren) {
  const { scopeKey } = useAuth();
  if (!scopeKey) throw new Error('회원 로그인 후 초안을 열 수 있어요.');
  const key = `team5-member-record-draft-v1.${scopeKey}`;
  const [draft, setDraft] = useState<Draft>(() => newDraft());
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const latest = useRef(draft);
  const enqueue = useRef(memberWriteQueue(key));
  const lease = useRef(getAuthLease()).current;
  const alive = useRef(true);
  const active = () => alive.current && isAuthLeaseCurrent(lease);
  const resetting = useRef(false);

  useEffect(() => {
    let mounted = true;
    alive.current = true;
    enqueue.current(async () => {}).then(() => AsyncStorage.getItem(key))
      .then(async value => {
        if (!mounted || !active()) return;
        if (!value) {
          await enqueue.current(() => AsyncStorage.setItem(key, JSON.stringify(latest.current)));
          return;
        }
        const parsed = JSON.parse(value) as Draft;
        if (!parsed.requestId || !parsed.setup || !parsed.symptoms) {
          throw new Error('초안 형식 오류');
        }
        latest.current = parsed;
        setDraft(parsed);
      })
      .catch(() => {
        if (mounted && active()) setStorageError('저장된 초안을 읽지 못했어요. 기존 데이터는 덮어쓰지 않았어요.');
      })
      .finally(() => { if (mounted && active()) setReady(true); });
    return () => { mounted = false; alive.current = false; };
  // AuthGate remounts this provider with a new key for every member.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = (change: DraftChange) => {
    assertAuthLease(lease);
    if (!alive.current) return Promise.reject(new Error('닫힌 기록 화면의 요청을 중단했어요.'));
    const next = { ...latest.current, ...(typeof change === 'function' ? change(latest.current) : change) };
    latest.current = next;
    setDraft(next);
    const serialized = JSON.stringify(next);
    return enqueue.current(() => AsyncStorage.setItem(key, serialized))
      .then(() => { if (active()) setStorageError(''); })
      .catch(error => {
        if (active()) setStorageError('초안을 기기에 저장하지 못했어요. 저장 공간을 확인해 주세요.');
        throw error;
      });
  };

  const update = (change: DraftChange) => {
    // An in-flight analysis poll must not enqueue the old draft behind reset.
    if (resetting.current || !active()) return;
    void persist(change).catch(() => {});
  };

  const reset = async () => {
    assertAuthLease(lease);
    if (resetting.current) throw new Error('초안 정리를 완료한 뒤 다시 시도해 주세요.');
    resetting.current = true;
    const next = newDraft();
    try {
      await enqueue.current(() => commitAfterWrite(
        next,
        value => AsyncStorage.setItem(key, JSON.stringify(value)),
        value => {
          if (!active()) return;
          latest.current = value;
          setDraft(value);
          setStorageError('');
        },
      ));
    } catch (error) {
      // Keep the original pending body/request ID in memory and on disk.
      if (active()) setStorageError('기기 초안을 정리하지 못했어요. 기존 초안과 저장 요청을 유지했어요.');
      throw error;
    } finally {
      resetting.current = false;
    }
  };

  return <Context.Provider value={{ draft, ready, storageError, update, persist, reset }}>
    {children}
  </Context.Provider>;
}

export function useDraft() {
  const value = useContext(Context);
  if (!value) throw new Error('DraftProvider가 필요합니다.');
  return value;
}
