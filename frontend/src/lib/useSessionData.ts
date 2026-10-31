import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { errorMessage, getMovements, listSessions } from './api';
import type { Movements, Session } from './types';

type Snapshot = { participant: string; items: Session[]; loaded: boolean; error: string };

/** Original tab navigation has no Router context; poll using native app activity. */
export function useSessionData(participant: string, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ participant: '', items: [], loaded: false, error: '' });
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const visible = snapshot.participant === participant;

  useEffect(() => {
    if (!enabled) return;
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(participant)) {
      setSnapshot({ participant, items: [], loaded: false, error: '새 기록 화면에서 참여자 ID를 입력해 주세요. 영문·숫자·하이픈·밑줄을 사용할 수 있어요.' });
      setLoading(false);
      return;
    }
    let disposed = false;
    let running = false;
    let generation = 0;
    const load = async () => {
      if (disposed || running || AppState.currentState !== 'active') return;
      running = true;
      const ticket = generation;
      const valid = () => !disposed && ticket === generation && AppState.currentState === 'active';
      setLoading(true);
      try {
        // Read every server page; totals and weekly counts must not describe only page 1.
        const records = new Map<string, Session>();
        let offset = 0;
        let total = Infinity;
        while (offset < total && valid()) {
          const page = await listSessions({ participant_id: participant, limit: 200, offset });
          if (!valid()) return;
          page.items.forEach(item => records.set(item.id, item));
          total = page.total;
          offset += page.items.length;
          if (!page.items.length) break;
        }
        if (valid()) setSnapshot({ participant, items: [...records.values()], loaded: true, error: '' });
      } catch (error) {
        if (valid()) setSnapshot(old => ({
          participant,
          items: old.participant === participant ? old.items : [],
          loaded: old.participant === participant && old.loaded,
          error: errorMessage(error),
        }));
      } finally {
        running = false;
        if (!disposed) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 10000);
    const listener = AppState.addEventListener('change', state => {
      generation += 1;
      if (state === 'active') void load();
    });
    return () => { disposed = true; generation += 1; clearInterval(timer); listener.remove(); };
  }, [participant, enabled, revision]);

  return {
    items: visible ? snapshot.items : [],
    loaded: visible && snapshot.loaded,
    error: visible ? snapshot.error : '',
    loading: enabled && (loading || !visible),
    refresh,
  };
}

export function useMovementCatalog() {
  const [catalog, setCatalog] = useState<Movements | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    const ticket = ++generation.current;
    void getMovements().then(value => {
      if (generation.current === ticket) { setCatalog(value); setError(''); }
    }).catch(reason => { if (generation.current === ticket) setError(errorMessage(reason)); });
    return () => { generation.current += 1; };
  }, [revision]);
  return { catalog, error, refresh };
}
