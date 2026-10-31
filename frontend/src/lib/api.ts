import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';
import type { Analysis, LocalVideo, Movements, Session, SessionInput, Setup, Video } from './types';
const host = Constants.expoConfig?.hostUri?.split(':')[0];
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || `http://${host || (Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1')}:8000`).replace(/\/$/, '');
export const mediaUrl = (path: string) => /^https?:\/\//.test(path) ? path : `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`;
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); this.name = 'ApiError'; } }
export function errorMessage(e: unknown) { return e instanceof Error ? e.message : '요청을 완료하지 못했어요.'; }
function detail(body: unknown) { const d = (body as { detail?: unknown })?.detail; return typeof d === 'string' ? d : d ? JSON.stringify(d) : '서버가 요청을 처리하지 못했어요.'; }
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 20000);
  try { const response = await fetch(`${API_URL}${path}`, { ...init, signal: controller.signal, headers: { 'Content-Type': 'application/json', ...init?.headers } }); const body = await response.json(); if (!response.ok) throw new ApiError(detail(body), response.status); return body as T; }
  catch (e) { if (e instanceof TypeError || (e instanceof Error && e.name === 'AbortError')) throw new Error(`서버에 연결할 수 없어요. 백엔드 주소와 연결을 확인해 주세요. (${API_URL})`); throw e; }
  finally { clearTimeout(timer); }
}
export const getMovements = () => request<Movements>('/movements');
export const getAnalysis = (id: string) => request<Analysis>(`/analyses/${encodeURIComponent(id)}`);
export const startAnalysis = (video_id: string, setup: Setup, request_id: string) => request<Analysis>('/analyses', { method: 'POST', body: JSON.stringify({ video_id, setup, request_id }) });
export const saveSession = (body: SessionInput) => request<Session>('/sessions', { method: 'POST', body: JSON.stringify(body) });
export const getSession = (id: string) => request<Session>(`/sessions/${encodeURIComponent(id)}`);
export const patchSession = (id: string, analysis_id: string) => request<Session>(`/sessions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ analysis_id }) });
export function query(filters: Record<string, string | number | undefined>) { return Object.entries(filters).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&'); }
export const listSessions = (filters: Record<string, string | number | undefined>) => request<{ items: Session[]; total: number }>(`/sessions?${query(filters)}`);
export async function uploadVideo(file: LocalVideo, onProgress: (percent: number) => void): Promise<Video> {
  const task = FS.createUploadTask(`${API_URL}/videos`, file.uri, { httpMethod: 'POST', uploadType: FS.FileSystemUploadType.MULTIPART, fieldName: 'file', mimeType: file.mimeType, parameters: { request_id: file.requestId, original_filename: file.name } }, progress => { if (progress.totalBytesExpectedToSend > 0) onProgress(Math.min(100, Math.round(100 * progress.totalBytesSent / progress.totalBytesExpectedToSend))); });
  const timeout = setTimeout(() => { void task.cancelAsync().catch(() => {}); }, 10 * 60 * 1000);
  try { const response = await task.uploadAsync(); if (!response) throw new Error('업로드가 중단됐어요. 선택한 파일로 다시 시도할 수 있어요.'); let body; try { body = JSON.parse(response.body); } catch { throw new Error('서버 응답을 읽지 못했어요. 다시 시도해 주세요.'); } if (response.status < 200 || response.status >= 300) throw new Error(detail(body)); return body as Video; }
  finally { clearTimeout(timeout); }
}
export async function shareDownload(path: string, extension: 'csv' | 'pdf') {
  if (!FS.cacheDirectory) throw new Error('파일 저장소를 사용할 수 없어요.');
  const file = `${FS.cacheDirectory}team5-${Crypto.randomUUID()}.${extension}`;
  const response = await FS.downloadAsync(mediaUrl(path), file);
  if (response.status !== 200) { await FS.deleteAsync(file, { idempotent: true }); throw new Error('보고서를 다운로드하지 못했어요.'); }
  if (!await Sharing.isAvailableAsync()) throw new Error('이 기기에서 파일 공유를 사용할 수 없어요.');
  await Sharing.shareAsync(file, { mimeType: extension === 'pdf' ? 'application/pdf' : 'text/csv', dialogTitle: '기록 보고서 저장·공유' });
}
