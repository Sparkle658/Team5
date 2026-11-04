import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { errorMessage, getMovements, listSessions } from './api';
import { useAuth } from './auth';
import { getAuthLease, isAuthLeaseCurrent } from './auth-session';
import type { Movements, Session } from './types';

type Snapshot = { scope: string | null; items: Session[]; loaded: boolean; error: string };

/** Original tab navigation has no Router context; poll using native app activity. */
export function useSessionData(enabled = true) {
  const { scopeKey } = useAuth();
  const [snapshot, setSnapshot] = useState<Snapshot>({ scope: null, items: [], loaded: false, error: '' });
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const visible = snapshot.scope === scopeKey;

  useEffect(() => {
    if (!enabled || !scopeKey) return;
    const lease = getAuthLease();
    let disposed = false;
    let running = false;
    let generation = 0;
    const load = async () => {
      if (disposed || running || !isAuthLeaseCurrent(lease) || AppState.currentState !== 'active') return;
      running = true;
      const ticket = generation;
      const valid = () => !disposed && isAuthLeaseCurrent(lease) && ticket === generation && AppState.currentState === 'active';
      setLoading(true);
      try {
        // Read every server page; totals and weekly counts must not describe only page 1.
        const records = new Map<string, Session>();
        let offset = 0;
        let total = Infinity;
        while (offset < total && valid()) {
          const page = await listSessions({ limit: 200, offset });
          if (!valid()) return;
          page.items.forEach(item => records.set(item.id, item));
          total = page.total;
          offset += page.items.length;
          if (!page.items.length) break;
        }
        if (valid()) setSnapshot({ scope: scopeKey, items: [...records.values()], loaded: true, error: '' });
      } catch (error) {
        if (valid()) setSnapshot(old => ({
          scope: scopeKey,
          items: old.scope === scopeKey ? old.items : [],
          loaded: old.scope === scopeKey && old.loaded,
          error: errorMessage(error),
        }));
      } finally {
        running = false;
        if (!disposed && isAuthLeaseCurrent(lease)) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 10000);
    const listener = AppState.addEventListener('change', state => {
      generation += 1;
      if (state === 'active') void load();
    });
    return () => { disposed = true; generation += 1; clearInterval(timer); listener.remove(); };
  }, [scopeKey, enabled, revision]);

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
