import type { CaptureCheckResult, CaptureCheckStage, Side } from './types';

export const CAPTURE_GUIDANCE_MODE = 'directional' as const;
const codes = new Set(['ready', 'person_missing', 'multiple_people', 'landmarks_uncertain',
  'move_screen_left', 'move_screen_right', 'move_closer', 'move_farther', 'check_phone_height']);
const edges = new Set(['left', 'right', 'top', 'bottom']);
const issues = new Set(['boundary_clearance', 'frame_too_large', 'off_center', 'frame_too_small', 'vertical_alignment']);

/** A legacy server must not silently approve a check without the requested geometry policy. */
export function assertDirectionalCaptureResult(value: unknown, expected: {
  requestId: string; side: Side; stage: CaptureCheckStage;
}): asserts value is CaptureCheckResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('구도 검사 응답을 읽지 못했어요.');
  const result = value as Record<string, unknown>;
  if (result.guidance_mode !== CAPTURE_GUIDANCE_MODE) {
    throw new Error('서버의 방향·거리 안내 버전을 확인하지 못했어요. 앱과 서버를 업데이트한 뒤 다시 시도해 주세요.');
  }
  if (result.request_id !== expected.requestId || result.side !== expected.side || result.stage !== expected.stage
    || typeof result.status !== 'string' || !['ready', 'adjust'].includes(result.status)
    || typeof result.guidance_code !== 'string' || !codes.has(result.guidance_code)
    || ((result.status === 'ready') !== (result.guidance_code === 'ready'))
    || !Array.isArray(result.clipped_edges) || !result.clipped_edges.every(edge => typeof edge === 'string' && edges.has(edge))
    || new Set(result.clipped_edges).size !== result.clipped_edges.length
    || !(result.framing_issue === null || (typeof result.framing_issue === 'string' && issues.has(result.framing_issue)))
    || (result.status === 'ready' && (result.clipped_edges.length > 0 || result.framing_issue !== null))
    || typeof result.framing_version !== 'string' || !result.framing_version
    || typeof result.model_version !== 'string' || !result.model_version
    || !result.measurements || typeof result.measurements !== 'object' || Array.isArray(result.measurements)
    || !Object.values(result.measurements).every(item => item === null || (typeof item === 'number' && Number.isFinite(item)))
    || !Array.isArray(result.limitations) || !result.limitations.every(item => typeof item === 'string')) {
    throw new Error('구도 검사 응답이 현재 촬영과 일치하지 않아요. 다시 시도해 주세요.');
  }
}
