import { useRef, useState } from 'react';
import { ApiError, errorMessage, saveSession } from './api';
import { useDraft } from './draft';
import { canEditRejectedSubmission, snapshotSubmission } from './recording-helpers';
import type { useCaptureAnalysis } from './useCaptureAnalysis';
import type { Session, SessionInput } from './types';

export function useRecordSubmission(recording: ReturnType<typeof useCaptureAnalysis>, onSaved: (record: Session) => void) {
  const { draft, ready, persist, reset } = useDraft();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const submit = async (movementId: string, symptomsOnly = false) => {
    if (locked.current || !ready || !recording.ready || recording.busy) return;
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
        participant_id: draft.participantId.trim(),
        captured_at: capture && draft.captureFileRequestId !== capture.file.requestId
          ? capture.file.capturedAt : draft.capturedAt,
        movement_id: movementId,
        setup: capture?.setup ?? draft.setup,
        video_id: capture?.video?.id ?? null,
        analysis_id: capture?.analysis?.id ?? null,
        symptoms: draft.symptoms,
      }, draft.pendingSave);
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(payload.participant_id)) {
        throw new Error('참여자 ID는 영문·숫자·하이픈·밑줄로 1~100자 입력해 주세요.');
      }
      if (!Number.isFinite(new Date(payload.captured_at).getTime()) || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(payload.captured_at)) {
        throw new Error('기록 시각에 날짜·시간과 시간대(Z 또는 +09:00)를 함께 입력해 주세요.');
      }
      // Freeze the complete body before HTTP; an uncertain response retries this ID/body.
      await persist({ participantId: payload.participant_id, pendingSave: payload, step: 3 });
      const record = await saveSession(payload);
      try {
        await recording.clear();
        await reset();
      } catch {
        throw new Error('서버에는 저장됐지만 기기 초안을 정리하지 못했어요. 같은 내용으로 저장을 재시도하면 기존 기록을 확인하고 정리해요.');
      }
      onSaved(record);
    } catch (reason) {
      if (reason instanceof ApiError && canEditRejectedSubmission(reason.status)) {
        await persist({ pendingSave: null }).catch(() => {});
      }
      setError(errorMessage(reason));
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };
  return { saving, error, submit };
}
