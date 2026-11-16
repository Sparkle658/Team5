import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import { API_URL, ApiError, changeMemberPassword, clearMemberTemporaryFiles, errorMessage, getCurrentMember, loginMember, patchCurrentMember, registerMember, revokeSession, withdrawMember } from './api';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, onUnauthorized, setApiSession, type AuthLease } from './auth-session';
import { memberScope } from './auth-scope';
import { createWriteQueue } from './recording-helpers';
import { memberWriteQueue } from './member-storage';
import type { AuthResult, Member } from './types';
import { isValidProfile, type RomProfile } from './rom-assessment';

type Status = 'loading' | 'authenticated' | 'anonymous' | 'offline';
type StoredSession = { kind: 'active' | 'signed_out'; session: AuthResult };
type AuthContextValue = {
  user: Member | null; status: Status; error: string; scopeKey: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, nickname: string, profile: RomProfile) => Promise<void>;
  logout: () => Promise<void>; retryRestore: () => Promise<void>;
  updateNickname: (nickname: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  withdraw: (currentPassword: string) => Promise<void>;
};
const Context = createContext<AuthContextValue | null>(null);
const enqueueStorage = createWriteQueue();
let keyPromise: Promise<string> | null = null;
const storageKey = () => keyPromise ??= Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, API_URL).then(hash => `team5.auth.v1.${hash}`);
async function readStored(): Promise<StoredSession | null> {
  const value = await SecureStore.getItemAsync(await storageKey());
  if (!value) return null;
  const parsed = JSON.parse(value) as StoredSession;
  if (!['active', 'signed_out'].includes(parsed.kind) || !parsed.session?.token || !parsed.session.user?.id || !Number.isFinite(Date.parse(parsed.session.expires_at))) throw new Error('저장된 로그인 정보를 읽지 못했어요. 로그아웃 후 다시 로그인해 주세요.');
  return parsed;
}
const writeStored = (value: StoredSession) => enqueueStorage(async () => {
  await SecureStore.setItemAsync(await storageKey(), JSON.stringify(value), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
});
const removeStoredToken = (token: string, signedOutOnly = false) => enqueueStorage(async () => {
  const stored = await readStored();
  if (stored?.session.token === token && (!signedOutOnly || stored.kind === 'signed_out')) await SecureStore.deleteItemAsync(await storageKey());
});
async function flushSignedOut() {
  await enqueueStorage(async () => {});
  const stored = await readStored();
  if (stored?.kind !== 'signed_out') return;
  if (Date.parse(stored.session.expires_at) > Date.now()) {
    try { await revokeSession(stored.session.token); }
    catch (error) { if (!(error instanceof ApiError && error.status === 401)) throw error; }
  }
  await removeStoredToken(stored.session.token, true);
}
function validatePassword(password: string) {
  const length = [...password].length;
  if (length < 4 || length > 128) throw new Error('비밀번호는 4–128자로 입력해 주세요.');
}
function validateNickname(nickname: string) {
  const trimmed = nickname.trim();
  if ([...trimmed].length < 1 || [...trimmed].length > 30) throw new Error('닉네임은 1~30자로 입력해 주세요.');
  return trimmed;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<Member | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const session = useRef<AuthResult | null>(null);
  const mounted = useRef(true);
  const locked = useRef(false);
  const intent = useRef(0);

  const forget = (message = '') => {
    const previous = session.current;
    intent.current += 1;
    session.current = null;
    setApiSession(null, null);
    if (mounted.current) { setUser(null); setStatus('anonymous'); setError(message); }
    if (previous) void clearMemberTemporaryFiles(previous.user.id).catch(() => {});
  };
  const expire = (lease: AuthLease) => {
    if (!isAuthLeaseCurrent(lease) || !lease.token) return;
    forget('로그인 기간이 만료됐어요. 다시 로그인해 주세요.');
    void removeStoredToken(lease.token).catch(() => {
      if (mounted.current) setError('만료된 로그인 정보를 정리하지 못했어요. 다시 로그인해 주세요.');
    });
  };

  const restore = async () => {
    const ticket = ++intent.current;
    if (mounted.current) { setStatus('loading'); setError(''); }
    try {
      await enqueueStorage(async () => {});
      const stored = await readStored();
      if (!mounted.current || ticket !== intent.current) return;
      if (!stored || stored.kind === 'signed_out') {
        forget();
        if (stored) void flushSignedOut().catch(() => {});
        return;
      }
      session.current = stored.session;
      const lease = setApiSession(stored.session.token, stored.session.user.id);
      if (Date.parse(stored.session.expires_at) <= Date.now()) { expire(lease); return; }
      const confirmed = await getCurrentMember();
      if (!mounted.current || ticket !== intent.current) return;
      assertAuthLease(lease);
      const next = { ...stored.session, user: confirmed };
      await writeStored({ kind: 'active', session: next });
      if (!mounted.current || ticket !== intent.current) return;
      session.current = next;
      setUser(confirmed); setStatus('authenticated');
    } catch (reason) {
      if (!mounted.current || ticket !== intent.current) return;
      // A network failure retains the encrypted credential and all member drafts.
      setUser(null); setStatus('offline'); setError(errorMessage(reason));
    }
  };

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = onUnauthorized(expire);
    void restore();
    return () => { mounted.current = false; intent.current += 1; unsubscribe(); setApiSession(null, null); };
  // The provider owns a single application-wide session lifecycle.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status !== 'authenticated') return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const current = session.current;
      if (!current) return;
      const remaining = Date.parse(current.expires_at) - Date.now();
      if (remaining <= 0) { expire(getAuthLease()); return; }
      clearTimeout(timer);
      timer = setTimeout(check, Math.min(remaining, 2147000000));
    };
    check();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, user?.id]);

  const exclusive = async (action: () => Promise<void>) => {
    if (locked.current) throw new Error('이전 요청이 끝난 뒤 다시 시도해 주세요.');
    locked.current = true;
    setError('');
    try { await action(); }
    catch (reason) { if (mounted.current) setError(errorMessage(reason)); throw reason; }
    finally { locked.current = false; }
  };
  const accept = async (result: AuthResult) => {
    try { await writeStored({ kind: 'active', session: result }); }
    catch (reason) { void revokeSession(result.token).catch(() => {}); throw reason; }
    session.current = result;
    setApiSession(result.token, result.user.id);
    if (mounted.current) { setUser(result.user); setStatus('authenticated'); setError(''); }
  };
  const login = (email: string, password: string) => exclusive(async () => {
    await flushSignedOut();
    await accept(await loginMember(email.trim().toLowerCase(), password));
  });
  const register = (email: string, password: string, nickname: string, profile: RomProfile) => exclusive(async () => {
    validatePassword(password);
    const name = validateNickname(nickname);
    if (!isValidProfile(profile)) throw new Error('출생연도와 성별을 확인해 주세요.');
    await flushSignedOut();
    await accept(await registerMember(email.trim().toLowerCase(), password, name, profile));
  });
  const logout = () => exclusive(async () => {
    const previous = session.current;
    if (!previous) {
      await enqueueStorage(async () => { await SecureStore.deleteItemAsync(await storageKey()); });
      forget(); return;
    }
    // Persist sign-out before clearing memory: a failed revoke must never restore it.
    await writeStored({ kind: 'signed_out', session: previous });
    forget();
    void flushSignedOut().catch(() => {});
  });
  const updateNickname = (nickname: string) => exclusive(async () => {
    const lease = getAuthLease();
    const updated = await patchCurrentMember(validateNickname(nickname));
    assertAuthLease(lease);
    if (!session.current) return;
    const next = { ...session.current, user: updated };
    await writeStored({ kind: 'active', session: next });
    assertAuthLease(lease);
    session.current = next;
    setUser(updated);
  });
  const changePassword = (currentPassword: string, newPassword: string) => exclusive(async () => {
    validatePassword(newPassword);
    const lease = getAuthLease();
    await changeMemberPassword(currentPassword, newPassword);
    assertAuthLease(lease);
    forget('비밀번호를 변경했어요. 새 비밀번호로 다시 로그인해 주세요.');
    if (lease.token) await removeStoredToken(lease.token);
  });
  const withdraw = (currentPassword: string) => exclusive(async () => {
    const lease = getAuthLease();
    if (!lease.token || !lease.userId) throw new Error('다시 로그인해 주세요.');
    await withdrawMember(currentPassword, lease.token);
    // Server deletion is confirmed. Unlike logout, this device's drafts are
    // removed; a later signup is a new member and cannot claim research data.
    if (session.current?.user.id === lease.userId) forget('회원탈퇴가 완료됐어요.');
    const scope = memberScope(API_URL, lease.userId);
    const cleanup = await Promise.allSettled([
      removeStoredToken(lease.token),
      ...['team5-member-record-draft-v1.', 'team5-member-capture-analysis-v1.', 'team5-member-submission-outbox-v1.', 'team5-member-analysis-retries-v1.', 'team5.notifications-enabled.v1.', 'rom-profile.'].map(prefix => {
        const key = `${prefix}${scope}`;
        return memberWriteQueue(key)(() => AsyncStorage.removeItem(key));
      }),
      clearMemberTemporaryFiles(lease.userId),
      FS.documentDirectory ? FS.deleteAsync(`${FS.documentDirectory}member-record-drafts/${scope}/`, { idempotent: true }) : Promise.resolve(),
    ]);
    if (cleanup.some(result => result.status === 'rejected')) throw new Error('회원탈퇴는 완료됐지만 기기의 일부 임시 자료를 정리하지 못했어요.');
  });

  return <Context.Provider value={{ user, status, error, scopeKey: user ? memberScope(API_URL, user.id) : null,
    login, register, logout, retryRestore: () => exclusive(restore), updateNickname, changePassword, withdraw }}>
    {children}
  </Context.Provider>;
}
export function useAuth() {
  const context = useContext(Context);
  if (!context) throw new Error('AuthProvider가 필요합니다.');
  return context;
}
