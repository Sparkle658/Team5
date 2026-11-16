import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, getPeerProfile, putPeerProfile, type PeerProfileBody } from './api';
import { useAuth } from './auth';
import { isValidProfile, type RomProfile } from './rom-assessment';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, type AuthLease } from './auth-session';
import { memberWriteQueue } from './member-storage';

/**
 * Birth year and sex live on the member account (server) so every device shares them.
 * A per-member device copy shows the last known value immediately and while offline.
 */
const keyFor = (scope: string) => `rom-profile.${scope}`;
type Entry = { scope: string; profile: RomProfile | null; ready: boolean; error: string };
// Account edits update every mounted result screen without refetching.
const listeners = new Set<(entry: Entry) => void>();
const broadcast = (entry: Entry) => listeners.forEach(listener => listener(entry));
const revisions = new Map<string, number>();
const revisionFor = (scope: string) => revisions.get(scope) ?? 0;

function fromBody(body: PeerProfileBody | null | undefined): RomProfile | null {
  const profile = body && { birthYear: body.birth_year, sex: body.sex };
  return isValidProfile(profile) ? profile : null;
}

async function readCache(scope: string): Promise<RomProfile | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(scope));
    const parsed = raw ? JSON.parse(raw) : null;
    return isValidProfile(parsed) ? parsed : null;
  } catch { return null; }
}

async function writeCache(scope: string, profile: RomProfile | null) {
  await memberWriteQueue(keyFor(scope))(async () => {
    if (profile) await AsyncStorage.setItem(keyFor(scope), JSON.stringify(profile));
    else await AsyncStorage.removeItem(keyFor(scope));
  });
}

async function persistProfile(scope: string, next: RomProfile, lease: AuthLease, expectedRevision?: number) {
  await memberWriteQueue(`rom-profile-requests.${scope}`)(async () => {
    assertAuthLease(lease);
    // A local-cache migration must not overwrite an edit made while it was waiting.
    if (expectedRevision !== undefined && revisionFor(scope) !== expectedRevision) return;
    const profile = fromBody(await putPeerProfile(next.birthYear, next.sex));
    assertAuthLease(lease);
    if (!profile) throw new Error('기본 정보를 저장하지 못했어요. 다시 시도해 주세요.');
    revisions.set(scope, revisionFor(scope) + 1);
    await writeCache(scope, profile).catch(() => {});
    assertAuthLease(lease);
    broadcast({ scope, profile, ready: true, error: '' });
  });
}

export function useRomProfile() {
  const { scopeKey } = useAuth();
  // Tagging the value with its member scope keeps a previous account's profile from showing.
  const [state, setState] = useState<Entry | null>(null);
  const active = useRef(false);
  const scopeRef = useRef(scopeKey);
  const request = useRef(0);
  scopeRef.current = scopeKey;
  const reload = useCallback(async () => {
    if (!scopeKey) return;
    const ticket = ++request.current;
    const lease = getAuthLease();
    const revision = revisionFor(scopeKey);
    const current = () => active.current && scopeRef.current === scopeKey && ticket === request.current && isAuthLeaseCurrent(lease);
    setState(previous => ({ scope: scopeKey, profile: previous?.scope === scopeKey ? previous.profile : null,
      ready: previous?.scope === scopeKey && !!previous.profile, error: '' }));
    const cached = await readCache(scopeKey);
    if (!current()) return;
    if (cached) setState(previous => previous?.scope === scopeKey && previous.profile ? previous : { scope: scopeKey, profile: cached, ready: true, error: '' });
    try {
      const profile = fromBody(await getPeerProfile());
      if (!current() || revisionFor(scopeKey) !== revision) return;
      // A value entered before server storage existed is uploaded once instead of being lost.
      if (!profile && cached) {
        await persistProfile(scopeKey, cached, lease, revision);
        return;
      }
      await writeCache(scopeKey, profile).catch(() => {});
      if (current() && revisionFor(scopeKey) === revision) broadcast({ scope: scopeKey, profile, ready: true, error: '' });
    } catch (reason) {
      if (current() && revisionFor(scopeKey) === revision) setState(previous => ({
        scope: scopeKey, profile: previous?.scope === scopeKey ? previous.profile : cached,
        ready: true, error: errorMessage(reason),
      }));
    }
  }, [scopeKey]);
  useEffect(() => {
    active.current = true;
    const listener = (entry: Entry) => { if (entry.scope === scopeKey) setState(entry); };
    listeners.add(listener);
    void reload();
    return () => { active.current = false; request.current += 1; listeners.delete(listener); };
  }, [scopeKey, reload]);
  const save = useCallback(async (next: RomProfile) => {
    if (!scopeKey) throw new Error('다시 로그인해 주세요.');
    if (!isValidProfile(next)) throw new Error('출생연도와 성별을 확인해 주세요.');
    await persistProfile(scopeKey, next, getAuthLease());
  }, [scopeKey]);
  const entry = scopeKey && state?.scope === scopeKey ? state : null;
  return { profile: entry?.profile ?? null, loaded: entry?.ready ?? false, error: entry?.error ?? '', save, reload };
}
