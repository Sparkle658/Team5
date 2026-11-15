import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { getPeerProfile, putPeerProfile, type PeerProfileBody } from './api';
import { useAuth } from './auth';
import { isValidProfile, type RomProfile } from './rom-assessment';

/**
 * Birth year and sex live on the member account (server) so every device shares them.
 * A per-member device copy shows the last known value immediately and while offline.
 */
const keyFor = (scope: string) => `rom-profile.${scope}`;
type Entry = { scope: string; profile: RomProfile | null };
// Every mounted screen sees an edit made on the preparation screen without refetching.
const listeners = new Set<(entry: Entry) => void>();
const broadcast = (entry: Entry) => listeners.forEach(listener => listener(entry));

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
  if (profile) await AsyncStorage.setItem(keyFor(scope), JSON.stringify(profile));
  else await AsyncStorage.removeItem(keyFor(scope));
}

export function useRomProfile() {
  const { scopeKey } = useAuth();
  // Tagging the value with its member scope keeps a previous account's profile from showing.
  const [state, setState] = useState<Entry | null>(null);
  useEffect(() => {
    if (!scopeKey) return;
    let active = true;
    const listener = (entry: Entry) => { if (entry.scope === scopeKey) setState(entry); };
    listeners.add(listener);
    void (async () => {
      const cached = await readCache(scopeKey);
      if (active) setState(current => current?.scope === scopeKey ? current : { scope: scopeKey, profile: cached });
      try {
        let profile = fromBody(await getPeerProfile());
        // A value entered before server storage existed is uploaded once instead of being lost.
        if (!profile && cached) profile = fromBody(await putPeerProfile(cached.birthYear, cached.sex));
        await writeCache(scopeKey, profile).catch(() => {});
        if (active) broadcast({ scope: scopeKey, profile });
      } catch { /* Offline or server error: keep the device copy. */ }
    })();
    return () => { active = false; listeners.delete(listener); };
  }, [scopeKey]);
  const save = useCallback(async (next: RomProfile) => {
    if (!scopeKey) return;
    const profile = fromBody(await putPeerProfile(next.birthYear, next.sex));
    await writeCache(scopeKey, profile).catch(() => {});
    broadcast({ scope: scopeKey, profile });
  }, [scopeKey]);
  const loaded = !!scopeKey && state?.scope === scopeKey;
  return { profile: loaded ? state!.profile : null, loaded, save };
}
