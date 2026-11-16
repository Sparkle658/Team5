import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, registerCancellation, reportUnauthorized, SessionChangedError } from './auth-session';
import { isLocalMedia, memberScope, ownedApiUrl } from './auth-scope';
import { assertDirectionalCaptureResult, CAPTURE_GUIDANCE_MODE } from './capture-check-contract';
import { uploadVideoTransport } from './video-upload';
import type { Analysis, AngleObservation, AuthResult, CaptureCheckResult, CaptureCheckStage, LocalVideo, Member, Movements, Session, SessionInput, Setup, Side, Video } from './types';

// Every team client explicitly selects the same backend. Metro/tunnel addresses
// must never silently select a different database.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
export const mediaUrl = (path: string) => {
  if (!API_URL) throw new Error('서버 주소가 설정되지 않았어요. frontend/.env에 EXPO_PUBLIC_API_URL을 설정하고 Expo를 다시 시작해 주세요.');
  return ownedApiUrl(API_URL, /^https?:\/\//i.test(path) ? path : `${API_URL}/${path.replace(/^\/+/, '')}`);
};
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); this.name = 'ApiError'; } }
export function errorMessage(error: unknown) { return error instanceof Error ? error.message : '요청을 완료하지 못했어요.'; }
function detail(body: unknown) {
  const value = (body as { detail?: unknown })?.detail;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(item => typeof item?.msg === 'string' ? item.msg : '입력값을 확인해 주세요.').join('\n');
  return '서버가 요청을 처리하지 못했어요.';
}

function captureCheckError(body: unknown): string {
  const code = (body as { detail?: { code?: string } })?.detail?.code;
  const messages: Record<string, string> = {
    capture_check_busy: '서버가 다른 구도를 확인 중이에요. 잠시 후 다시 확인해요.',
    inference_unavailable: '서버의 구도 검사 모델을 사용할 수 없어요. 잠시 후 다시 시도해 주세요.',
    inference_timeout: '구도 검사 응답이 늦어 촬영을 시작하지 않았어요. 잠시 후 다시 시도해 주세요.',
    image_upload_timeout: '사진 전송이 지연됐어요. 인터넷 연결을 확인해 주세요.',
    image_too_large: '구도 검사 사진이 너무 커요. 촬영을 다시 시작해 주세요.',
    image_dimensions_too_large: '구도 검사 사진 크기를 처리하지 못했어요. 촬영을 다시 시작해 주세요.',
    invalid_jpeg: '구도 검사 사진을 읽지 못했어요. 촬영을 다시 시작해 주세요.',
    jpeg_required: '구도 검사 사진 형식이 맞지 않아요. 앱을 업데이트해 주세요.',
  };
  return code && messages[code] ? messages[code] : detail(body);
}

/** Bearer credentials never accompany external media URLs. Local drafts stay local. */
export function authenticatedMediaSource(uri: string): { uri: string; headers?: Record<string, string> } {
  if (isLocalMedia(uri)) return { uri };
  const lease = getAuthLease();
  if (!lease.token) throw new ApiError('로그인이 필요해요.', 401);
  return { uri: mediaUrl(uri), headers: { Authorization: `Bearer ${lease.token}` } };
}

type RequestOptions = { authenticated?: boolean; token?: string; detached?: boolean };
async function request<T>(path: string, init?: RequestInit, options: RequestOptions = {}): Promise<T> {
  const authenticated = options.authenticated !== false;
  const lease = getAuthLease();
  const token = options.token ?? (authenticated ? lease.token : null);
  if (authenticated && !token) throw new ApiError('로그인이 필요해요.', 401);
  const controller = new AbortController();
  const unregister = options.detached ? () => {} : registerCancellation(() => controller.abort());
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const headers = new Headers(init?.headers);
    headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(mediaUrl(path), { ...init, headers, signal: controller.signal, redirect: 'error', cache: 'no-store' });
    if (authenticated) assertAuthLease(lease);
    const body: unknown = response.status === 204 ? undefined : await response.json();
    if (authenticated) assertAuthLease(lease);
    if (!response.ok) {
      if (authenticated && response.status === 401) reportUnauthorized(lease);
      throw new ApiError(detail(body), response.status);
    }
    return body as T;
  } catch (error) {
    if (authenticated && !isAuthLeaseCurrent(lease) && !(error instanceof ApiError && error.status === 401)) throw new SessionChangedError();
    if (error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) {
      throw new Error(`서버에 연결할 수 없어요. 백엔드 주소와 연결을 확인해 주세요. (${API_URL})`);
    }
    throw error;
  } finally { clearTimeout(timeout); unregister(); }
}

export const loginMember = (email: string, password: string) => request<AuthResult>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, { authenticated: false });
export type RegistrationProfile = { birthYear: number; sex: 'male' | 'female' };
export const registerMember = (email: string, password: string, nickname: string, profile: RegistrationProfile) => request<AuthResult>('/auth/register', { method: 'POST', body: JSON.stringify({ email, password, nickname, birth_year: profile.birthYear, sex: profile.sex }) }, { authenticated: false });
export const getCurrentMember = () => request<Member>('/auth/me');
export const patchCurrentMember = (nickname: string) => request<Member>('/auth/me', { method: 'PATCH', body: JSON.stringify({ nickname }) });
export type PeerProfileBody = { birth_year: number | null; sex: 'male' | 'female' | null };
export const getPeerProfile = () => request<PeerProfileBody>('/auth/me/peer-profile');
export const putPeerProfile = (birth_year: number, sex: 'male' | 'female') => request<PeerProfileBody>('/auth/me/peer-profile', { method: 'PUT', body: JSON.stringify({ birth_year, sex }) });
export const changeMemberPassword = (current_password: string, new_password: string) => request<void>('/auth/change-password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) });
// Polling may receive 401 as soon as the account is deleted. Let this explicit
// destructive request finish so local cleanup can follow a confirmed success.
export const withdrawMember = (current_password: string, token: string) => request<void>('/auth/me', { method: 'DELETE', body: JSON.stringify({ current_password }) }, { authenticated: false, token, detached: true });
// An old, already signed-out session can only be used for revocation.
export const revokeSession = (token: string) => request<void>('/auth/logout', { method: 'POST' }, { authenticated: false, token, detached: true });
export const getMovements = () => request<Movements>('/movements', undefined, { authenticated: false });
export const getAnalysis = (id: string) => request<Analysis>(`/analyses/${encodeURIComponent(id)}`);
export const getAngleAt = (analysisId: string, timeSeconds: number) => request<AngleObservation>(`/analyses/${encodeURIComponent(analysisId)}/angle-at?${query({ time_s: timeSeconds })}`);
export const startAnalysis = (video_id: string, setup: Setup, request_id: string) => request<Analysis>('/analyses', { method: 'POST', body: JSON.stringify({ video_id, setup, request_id }) });
export const saveSession = (body: SessionInput) => request<Session>('/sessions', { method: 'POST', body: JSON.stringify(body) });
export const getSession = (id: string) => request<Session>(`/sessions/${encodeURIComponent(id)}`);
export const patchSession = (id: string, analysis_id: string, setup?: Setup) => request<Session>(`/sessions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ analysis_id, ...(setup ? { setup } : {}) }) });
export function query(filters: Record<string, string | number | undefined>) {
  return Object.entries(filters).filter(([key, value]) => key !== 'participant_id' && value !== undefined && value !== '').map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join('&');
}
export const listSessions = (filters: Record<string, string | number | undefined> = {}) => request<{ items: Session[]; total: number }>(`/sessions?${query(filters)}`);

/** A transient JPEG, never a video upload or durable retry. Caller deletes it. */
export async function captureCheck(uri: string, side: Side, stage: CaptureCheckStage, requestId: string, signal?: AbortSignal): Promise<CaptureCheckResult> {
  const lease = getAuthLease();
  if (!lease.token) throw new ApiError('로그인이 필요해요.', 401);
  if (signal?.aborted) throw new Error('구도 검사를 중단했어요.');
  const task = FS.createUploadTask(mediaUrl(`/capture-checks?${query({ side, stage, request_id: requestId, guidance_mode: CAPTURE_GUIDANCE_MODE })}`), uri, {
    httpMethod: 'POST', uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${lease.token}`, 'Content-Type': 'image/jpeg' },
    sessionType: FS.FileSystemSessionType.FOREGROUND,
  });
  let cancelled = false;
  const cancel = () => { cancelled = true; void task.cancelAsync().catch(() => {}); };
  const unregister = registerCancellation(cancel);
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 15000);
  try {
    const response = await task.uploadAsync();
    assertAuthLease(lease);
    if (cancelled || signal?.aborted || !response) throw new Error('구도 검사 연결이 중단됐어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    let body: unknown;
    try { body = JSON.parse(response.body); } catch { throw new Error('구도 검사 응답을 읽지 못했어요. 다시 시도해 주세요.'); }
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 401) reportUnauthorized(lease);
      throw new ApiError(captureCheckError(body), response.status);
    }
    assertDirectionalCaptureResult(body, { requestId, side, stage });
    return body;
  } finally {
    clearTimeout(timeout);
    unregister();
    signal?.removeEventListener('abort', cancel);
  }
}

/** Preserve iOS background file uploads; Android uses an explicit native timeout below. */
async function uploadVideoWithFileSystem(file: LocalVideo, token: string, signal: AbortSignal, onProgress: (percent: number) => void) {
  const task = FS.createUploadTask(mediaUrl('/videos'), file.uri, {
    httpMethod: 'POST', uploadType: FS.FileSystemUploadType.MULTIPART, fieldName: 'file', mimeType: file.mimeType,
    parameters: { request_id: file.requestId, original_filename: file.name }, headers: { Authorization: `Bearer ${token}` },
  }, progress => {
    if (!signal.aborted && progress.totalBytesExpectedToSend > 0) onProgress(Math.min(100, Math.round(100 * progress.totalBytesSent / progress.totalBytesExpectedToSend)));
  });
  const cancel = () => { void task.cancelAsync().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 10 * 60 * 1000);
  try {
    if (signal.aborted) throw new SessionChangedError();
    const response = await task.uploadAsync();
    if (!response) throw new Error('업로드가 중단됐어요. 선택한 파일로 다시 시도할 수 있어요.');
    return response;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

export async function uploadVideo(file: LocalVideo, onProgress: (percent: number) => void): Promise<Video> {
  const lease = getAuthLease();
  if (!lease.token) throw new ApiError('로그인이 필요해요.', 401);
  const controller = new AbortController();
  const unregister = registerCancellation(() => controller.abort(new SessionChangedError()));
  const progress = (percent: number) => { if (isAuthLeaseCurrent(lease)) onProgress(percent); };
  try {
    const response = Platform.OS === 'android' ? await uploadVideoTransport({
      url: mediaUrl('/videos'), file, token: lease.token, signal: controller.signal,
      onProgress: progress,
    }) : await uploadVideoWithFileSystem(file, lease.token, controller.signal, progress);
    assertAuthLease(lease);
    let body: unknown;
    try { body = JSON.parse(response.body); } catch { throw new Error('서버 응답을 읽지 못했어요. 다시 시도해 주세요.'); }
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 401) reportUnauthorized(lease);
      throw new ApiError(detail(body), response.status);
    }
    return body as Video;
  } catch (error) {
    if (!isAuthLeaseCurrent(lease) && !(error instanceof ApiError && error.status === 401)) throw new SessionChangedError();
    throw error;
  } finally { unregister(); }
}

function reportFolder(userId: string) {
  if (!FS.cacheDirectory) throw new Error('파일 저장소를 사용할 수 없어요.');
  return `${FS.cacheDirectory}member-reports/${memberScope(API_URL, userId)}/`;
}
export async function clearMemberTemporaryFiles(userId: string) {
  await FS.deleteAsync(reportFolder(userId), { idempotent: true });
}
export async function shareDownload(path: string, extension: 'csv' | 'pdf') {
  const lease = getAuthLease();
  if (!lease.token || !lease.userId) throw new ApiError('로그인이 필요해요.', 401);
  const folder = reportFolder(lease.userId);
  await FS.makeDirectoryAsync(folder, { intermediates: true });
  assertAuthLease(lease);
  const file = `${folder}${Crypto.randomUUID()}.${extension}`;
  const task = FS.createDownloadResumable(mediaUrl(path), file, { headers: { Authorization: `Bearer ${lease.token}` } });
  const unregister = registerCancellation(() => { void task.pauseAsync().catch(() => {}); });
  try {
    const response = await task.downloadAsync();
    assertAuthLease(lease);
    if (!response || response.status !== 200) {
      if (response?.status === 401) reportUnauthorized(lease);
      throw new ApiError('보고서를 다운로드하지 못했어요.', response?.status ?? 0);
    }
    const available = await Sharing.isAvailableAsync();
    assertAuthLease(lease);
    if (!available) throw new Error('이 기기에서 파일 공유를 사용할 수 없어요.');
    await Sharing.shareAsync(file, { mimeType: extension === 'pdf' ? 'application/pdf' : 'text/csv', dialogTitle: '기록 보고서 저장·공유' });
  } finally { unregister(); await FS.deleteAsync(file, { idempotent: true }).catch(() => {}); }
}
