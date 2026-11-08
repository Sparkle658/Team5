import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Bell, X } from 'lucide-react-native';
import { API_URL, errorMessage, getSession } from './api';
import { useAuth } from './auth';
import { getAuthLease, isAuthLeaseCurrent } from './auth-session';
import { getCompletionInbox, readCompletionNotification, registerCompletionDevice, unregisterCompletionDevice } from './notifications-api';
import { notificationMatchesRecord, parseCompletionPush, type CompletionInbox, type CompletionNotification } from './notifications-contract';
import type { Session } from './types';
import { theme } from '../theme';

type NativeNotifications = typeof import('expo-notifications');
type PushStatus = 'available' | 'enabled' | 'unavailable' | 'denied';
type ContextValue = CompletionInbox & {
  banner: CompletionNotification | null; opening: boolean; error: string;
  refresh: () => Promise<void>; open: (event: CompletionNotification) => Promise<void>;
  dismiss: (event: CompletionNotification) => Promise<void>;
  pushStatus: PushStatus; pushBusy: boolean; pushMessage: string;
  enablePush: () => Promise<void>; disablePush: () => Promise<void>;
};
const Context = createContext<ContextValue | null>(null);
const EMPTY: CompletionInbox = { items: [], unread_count: 0 };
let nativePromise: Promise<NativeNotifications> | null = null;
let installationPromise: Promise<string> | null = null;

// Expo Go keeps the durable in-app inbox. Do not load the native push module there.
function supportsNativePush() {
  return (Platform.OS === 'ios' || Platform.OS === 'android') && !Constants.expoGoConfig && !Constants.expoVersion;
}
function projectId(): string | null {
  const value = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId
    ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  return typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) ? value : null;
}
function nativeNotifications() {
  if (!supportsNativePush()) return Promise.reject(new Error('앱을 열면 완료 알림을 확인할 수 있어요.'));
  return nativePromise ??= import('expo-notifications').then(module => {
    module.setNotificationHandler({ handleNotification: async notification => {
      const owned = !!parseCompletionPush(notification.request.content.data, getAuthLease().userId);
      const background = AppState.currentState !== 'active';
      // The active app has one inbox banner; suppress a duplicate system banner.
      return { shouldShowBanner: owned && background, shouldShowList: owned && background,
        shouldPlaySound: owned && background, shouldSetBadge: false };
    } });
    return module;
  }).catch(error => { nativePromise = null; throw error; });
}
function installationId() {
  return installationPromise ??= (async () => {
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, API_URL);
    const key = `team5.notification-installation.v1.${hash}`;
    const existing = await AsyncStorage.getItem(key);
    if (existing && /^[\da-f-]{36}$/i.test(existing)) return existing;
    const id = Crypto.randomUUID();
    await AsyncStorage.setItem(key, id);
    return id;
  })().catch(error => { installationPromise = null; throw error; });
}

type Props = PropsWithChildren<{ onOpenRecord: (record: Session) => void }>;
export function CompletionNotificationsProvider({ children, onOpenRecord }: Props) {
  const { scopeKey } = useAuth();
  // Token renewal/account switching must discard pending callbacks and visible inbox data.
  return <ScopedNotifications key={`${scopeKey}:${getAuthLease().generation}`} onOpenRecord={onOpenRecord}>{children}</ScopedNotifications>;
}

function ScopedNotifications({ children, onOpenRecord }: Props) {
  const { scopeKey } = useAuth();
  const [lease] = useState(getAuthLease);
  const mounted = useRef(true);
  const callbacks = useRef({ onOpenRecord });
  useEffect(() => { callbacks.current = { onOpenRecord }; }, [onOpenRecord]);
  const [inbox, setInbox] = useState<CompletionInbox>(EMPTY);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatus>(supportsNativePush() && projectId() ? 'available' : 'unavailable');
  const [pushMessage, setPushMessage] = useState('');
  const loading = useRef(false);
  const inboxGeneration = useRef(0);
  const acknowledgements = useRef(new Set<string>());
  const openingRef = useRef(false);
  const registering = useRef(false);
  const handledPushes = useRef(new Set<string>());
  const preferenceKey = `team5.notifications-enabled.v1.${scopeKey}`;
  const active = useCallback(() => mounted.current && !!scopeKey && isAuthLeaseCurrent(lease), [scopeKey, lease]);

  const refresh = useCallback(async () => {
    if (!active() || loading.current || AppState.currentState !== 'active') return;
    loading.current = true;
    const generation = inboxGeneration.current;
    try {
      const next = await getCompletionInbox();
      if (active() && AppState.currentState === 'active' && generation === inboxGeneration.current) setInbox(next);
    } catch { /* A background inbox retry must never block recording or saving. */ }
    finally { loading.current = false; }
  }, [active]);

  const dismiss = useCallback(async (event: CompletionNotification) => {
    if (!active() || acknowledgements.current.has(event.id)) return;
    acknowledgements.current.add(event.id);
    try {
      await readCompletionNotification(event.id);
      if (active()) {
        inboxGeneration.current += 1;
        setInbox(current => ({ items: current.items.filter(item => item.id !== event.id),
          unread_count: Math.max(0, current.unread_count - (current.items.some(item => item.id === event.id) ? 1 : 0)) }));
        setError('');
      }
    } catch (reason) { if (active()) setError(errorMessage(reason)); }
    finally { acknowledgements.current.delete(event.id); }
  }, [active]);

  const open = useCallback(async (event: CompletionNotification) => {
    if (!active() || openingRef.current) return;
    openingRef.current = true; setOpening(true); setError('');
    try {
      const record = await getSession(event.session_id);
      if (!active()) return;
      // A reanalysis can supersede an older event. Open only the current result.
      if (notificationMatchesRecord(event, record)) callbacks.current.onOpenRecord(record);
      await dismiss(event);
    } catch (reason) { if (active()) setError(errorMessage(reason)); }
    finally { openingRef.current = false; if (active()) setOpening(false); }
  }, [active, dismiss]);

  const registerPush = useCallback(async (askPermission: boolean) => {
    if (!active() || registering.current) return;
    if (!supportsNativePush() || !projectId()) {
      setPushStatus('unavailable'); setPushMessage('앱을 열면 완료 알림을 확인할 수 있어요.'); return;
    }
    registering.current = true; setPushBusy(true);
    try {
      const module = await nativeNotifications();
      if (!active()) return;
      if (Platform.OS === 'android') await module.setNotificationChannelAsync('analysis-completion', {
        name: '분석 완료', importance: module.AndroidImportance.DEFAULT,
      });
      let permission = await module.getPermissionsAsync();
      if (!active()) return;
      if (!permission.granted && askPermission && permission.canAskAgain) permission = await module.requestPermissionsAsync();
      if (!active()) return;
      if (!permission.granted) {
        setPushStatus('denied'); setPushMessage('휴대폰 설정에서 알림을 허용하면 완료 알림을 받을 수 있어요.');
        // A permission revoked in system Settings must also stop server delivery.
        const installation = await installationId();
        if (!active()) return;
        await unregisterCompletionDevice(installation);
        return;
      }
      const token = await module.getExpoPushTokenAsync({ projectId: projectId()! });
      if (!active()) return;
      const installation = await installationId();
      if (!active()) return;
      await registerCompletionDevice(installation, token.data, Platform.OS as 'ios' | 'android');
      if (!active()) return;
      await AsyncStorage.setItem(preferenceKey, 'true');
      if (active()) { setPushStatus('enabled'); setPushMessage('앱을 닫아도 분석 완료 알림을 받을 수 있어요.'); }
    } catch (reason) { if (active()) setPushMessage(errorMessage(reason)); }
    finally { registering.current = false; if (active()) setPushBusy(false); }
  }, [active, preferenceKey]);
  const enablePush = useCallback(() => registerPush(true), [registerPush]);
  const disablePush = useCallback(async () => {
    if (!active() || registering.current) return;
    registering.current = true; setPushBusy(true);
    try {
      const installation = await installationId();
      if (!active()) return;
      await unregisterCompletionDevice(installation);
      if (!active()) return;
      await AsyncStorage.setItem(preferenceKey, 'false');
      if (active()) { setPushStatus('available'); setPushMessage('완료 알림은 앱 안에서 확인할 수 있어요.'); }
    } catch (reason) { if (active()) setPushMessage(errorMessage(reason)); }
    finally { registering.current = false; if (active()) setPushBusy(false); }
  }, [active, preferenceKey]);

  useEffect(() => {
    mounted.current = true;
    const restorePush = async () => {
      if (!active()) return;
      try { if (await AsyncStorage.getItem(preferenceKey) === 'true' && active()) await registerPush(false); }
      catch { /* Retry when the app next becomes active. */ }
    };
    void Promise.resolve().then(() => { void refresh(); void restorePush(); });
    const timer = setInterval(() => void refresh(), 5000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') { void refresh(); void restorePush(); }
    });
    return () => { mounted.current = false; clearInterval(timer); subscription.remove(); };
  }, [active, refresh, preferenceKey, registerPush]);

  useEffect(() => {
    if (!supportsNativePush()) return;
    let disposed = false;
    const subscriptions: { remove: () => void }[] = [];
    const tapped = async (response: import('expo-notifications').NotificationResponse) => {
      const data = parseCompletionPush(response.notification.request.content.data, lease.userId);
      if (disposed || !active() || !data || handledPushes.current.has(data.notification_id)) return;
      handledPushes.current.add(data.notification_id);
      try {
        const record = await getSession(data.session_id);
        if (disposed || !active()) return;
        if (notificationMatchesRecord(data, record)) callbacks.current.onOpenRecord(record);
        await readCompletionNotification(data.notification_id);
        if (active()) { inboxGeneration.current += 1; await refresh(); }
      } catch (reason) {
        handledPushes.current.delete(data.notification_id);
        if (active()) { setError(errorMessage(reason)); void refresh(); }
      }
    };
    void nativeNotifications().then(async module => {
      if (disposed || !active()) return;
      subscriptions.push(module.addNotificationReceivedListener(notification => {
        if (parseCompletionPush(notification.request.content.data, lease.userId) && active()) void refresh();
      }));
      subscriptions.push(module.addNotificationResponseReceivedListener(response => { void tapped(response); }));
      subscriptions.push(module.addPushTokenListener(() => {
        void AsyncStorage.getItem(preferenceKey).then(value => { if (value === 'true' && active()) void registerPush(false); });
      }));
      const initial = await module.getLastNotificationResponseAsync();
      if (!disposed && active() && initial) {
        await tapped(initial);
        if (!disposed && active()) await module.clearLastNotificationResponseAsync();
      }
    }).catch(() => { /* The authenticated inbox works without native push support. */ });
    return () => { disposed = true; subscriptions.forEach(item => item.remove()); };
  }, [active, lease.userId, preferenceKey, refresh, registerPush]);

  return <Context.Provider value={{ ...inbox, banner: inbox.items[0] ?? null, opening, error, refresh, open, dismiss,
    pushStatus, pushBusy, pushMessage, enablePush, disablePush }}>{children}</Context.Provider>;
}

export function useCompletionNotifications() {
  const context = useContext(Context);
  if (!context) throw new Error('CompletionNotificationsProvider is required');
  return context;
}

/** Place below the safe-area header, outside the capture modal and form. */
export function CompletionNotificationBanner() {
  const { banner, unread_count: count, opening, error, open, dismiss } = useCompletionNotifications();
  if (!banner) return null;
  return <View style={styles.banner} accessibilityLiveRegion="polite">
    <Pressable accessibilityRole="button" accessibilityLabel={`${banner.title}. 기록 확인`} disabled={opening}
      onPress={() => void open(banner)} style={styles.bannerAction}>
      <Bell size={20} color={theme.action.primary} />
      <View style={styles.content}><Text style={styles.title}>{banner.title}{count > 1 ? ` · ${count}건` : ''}</Text>
        <Text style={styles.text}>{banner.body}</Text>{!!error && <Text style={styles.error}>{error}</Text>}</View>
      {opening && <ActivityIndicator color={theme.action.primary} />}
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="알림 확인하고 닫기" disabled={opening} onPress={() => void dismiss(banner)} style={styles.dismiss}>
      <X size={20} color={theme.text.secondary} />
    </Pressable>
  </View>;
}

/** Optional settings action: requesting permission is always an explicit choice. */
export function CompletionNotificationSettings() {
  const { pushStatus, pushBusy, pushMessage, enablePush, disablePush } = useCompletionNotifications();
  return <View style={styles.settings}>
    <Text style={styles.title}>분석 완료 알림</Text>
    {pushStatus === 'unavailable' ? <Text style={styles.text}>앱을 열면 완료 알림을 확인할 수 있어요.</Text>
      : <Pressable accessibilityRole="button" disabled={pushBusy} style={styles.settingsAction}
        onPress={() => void (pushStatus === 'enabled' ? disablePush() : enablePush())}>
        <Text style={styles.link}>{pushBusy ? '알림 설정 중' : pushStatus === 'enabled' ? '휴대폰 알림 끄기' : '휴대폰으로 완료 알림 받기'}</Text>
        {pushBusy && <ActivityIndicator color={theme.action.primary} />}
      </Pressable>}
    {!!pushMessage && pushStatus !== 'unavailable' && <Text style={styles.text}>{pushMessage}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  banner: { marginHorizontal: theme.space[16], marginVertical: theme.space[8], paddingLeft: theme.space[12],
    borderRadius: theme.radius[16], backgroundColor: theme.action.soft, flexDirection: 'row', alignItems: 'center' },
  bannerAction: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: theme.space[12], paddingVertical: theme.space[12] },
  content: { flex: 1, gap: theme.space[4] },
  dismiss: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600], color: theme.text.primary },
  text: { fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20], color: theme.text.secondary },
  error: { fontSize: theme.fontSize[13], color: theme.feedback.error.color },
  settings: { gap: theme.space[8] },
  settingsAction: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: theme.space[8] },
  link: { fontSize: theme.fontSize[14], color: theme.action.primary },
});
