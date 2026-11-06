import { useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage, saveSession } from './api';
import { useDraft } from './draft';
import { canEditRejectedSubmission, snapshotSubmission } from './recording-helpers';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, SessionChangedError } from './auth-session';
import type { useCaptureAnalysis } from './useCaptureAnalysis';
import type { MovementId, Session, SessionInput } from './types';

export function useRecordSubmission(recording: ReturnType<typeof useCaptureAnalysis>, onSaved: (record: Session) => void) {
  const { draft, ready, persist, reset } = useDraft();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const mounted = useRef(true);
  const lease = useRef(getAuthLease()).current;
  const active = () => mounted.current && isAuthLeaseCurrent(lease);
  const assertActive = () => { assertAuthLease(lease); if (!mounted.current) throw new SessionChangedError(); };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const submit = async (movementId: string, symptomsOnly = false) => {
    if (!active() || locked.current || !ready || !recording.ready || recording.busy) return;
    locked.current = true;
    setSaving(true);
    setError('');
    try {
      const capture = symptomsOnly ? null : recording.capture;
      if (!draft.pendingSave && capture && !capture.video) {
        throw new Error('영상 업로드가 완료되지 않았어요. 다시 시도하거나 ‘영상 없이 증상만 저장’을 선택해 주세요.');
      }
      const payload = snapshotSubmission<SessionInput>({
        request_id: draft.requestId,
        captured_at: capture && draft.captureFileRequestId !== capture.file.requestId
          ? capture.file.capturedAt : draft.capturedAt,
        // A recorded video fixes the movement; the setup always states it so the server can match them.
        movement_id: capture?.setup.movement_id ?? movementId,
        setup: { ...(capture?.setup ?? draft.setup), movement_id: (capture?.setup.movement_id ?? movementId) as MovementId },
        video_id: capture?.video?.id ?? null,
        analysis_id: capture?.analysis?.id ?? null,
        symptoms: draft.symptoms,
      }, draft.pendingSave);
      if (!Number.isFinite(new Date(payload.captured_at).getTime()) || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(payload.captured_at)) {
        throw new Error('기록 시각에 날짜·시간과 시간대(Z 또는 +09:00)를 함께 입력해 주세요.');
      }
      // Freeze the complete body before HTTP; an uncertain response retries this ID/body.
      await persist({ pendingSave: payload, step: 3 });
      assertActive();
      const record = await saveSession(payload);
      assertActive();
      try {
        await recording.clear();
        assertActive();
        await reset();
      } catch {
        throw new Error('서버에는 저장됐지만 기기 초안을 정리하지 못했어요. 같은 내용으로 저장을 재시도하면 기존 기록을 확인하고 정리해요.');
      }
      assertActive();
      onSaved(record);
    } catch (reason) {
      if (!active()) return;
      if (reason instanceof ApiError && canEditRejectedSubmission(reason.status)) {
        await persist({ pendingSave: null }).catch(() => {});
      }
      if (active()) setError(errorMessage(reason));
    } finally {
      locked.current = false;
      if (active()) setSaving(false);
    }
  };
  return { saving, error, submit };
}
