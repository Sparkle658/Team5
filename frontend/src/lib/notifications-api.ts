import { ApiError, mediaUrl } from './api';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, registerCancellation, reportUnauthorized, SessionChangedError } from './auth-session';
import { parseCompletionInbox, parseCompletionNotification } from './notifications-contract';

async function notificationRequest(path: string, init?: RequestInit): Promise<unknown> {
  const lease = getAuthLease();
  if (!lease.token) throw new ApiError('로그인이 필요해요.', 401);
  const controller = new AbortController();
  const unregister = registerCancellation(() => controller.abort());
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(mediaUrl(path), { ...init, signal: controller.signal, redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lease.token}` } });
    assertAuthLease(lease);
    const body: unknown = response.status === 204 ? undefined : await response.json();
    assertAuthLease(lease);
    if (!response.ok) {
      if (response.status === 401) reportUnauthorized(lease);
      const detail = (body as { detail?: unknown })?.detail;
      throw new ApiError(typeof detail === 'string' ? detail : '알림 요청을 완료하지 못했어요.', response.status);
    }
    return body;
  } catch (error) {
    if (!isAuthLeaseCurrent(lease) && !(error instanceof ApiError && error.status === 401)) throw new SessionChangedError();
    if (error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) throw new Error('알림 서버 연결을 확인해 주세요.');
    throw error;
  } finally { clearTimeout(timer); unregister(); }
}

export async function getCompletionInbox() {
  return parseCompletionInbox(await notificationRequest('/notifications?unread_only=true&limit=50'));
}
export async function readCompletionNotification(id: string) {
  return parseCompletionNotification(await notificationRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }));
}
export async function registerCompletionDevice(installation_id: string, expo_push_token: string, platform: 'ios' | 'android') {
  await notificationRequest('/notification-devices', { method: 'PUT', body: JSON.stringify({ installation_id, expo_push_token, platform }) });
}
export async function unregisterCompletionDevice(installationId: string) {
  await notificationRequest(`/notification-devices/${encodeURIComponent(installationId)}`, { method: 'DELETE' });
}
