import { useEffect, useRef, useState } from 'react';
import { errorMessage } from './api';
import { useDraft } from './draft';
import { snapshotSubmission } from './recording-helpers';
import { useSubmissionOutbox } from './submission-outbox';
import { assertAuthLease, getAuthLease, isAuthLeaseCurrent, SessionChangedError } from './auth-session';
import { isLegacyRecordTimestamp, isRecordDate, toRecordDate } from './record-date';
import { newAnalysisSetup } from './analysis-setup';
import type { useCaptureAnalysis } from './useCaptureAnalysis';
import type { MovementId, Session, SessionInput } from './types';

export function useRecordSubmission(recording: ReturnType<typeof useCaptureAnalysis>, onSaved: (record: Session | null) => void) {
  const { draft, ready, reset } = useDraft();
  const outbox = useSubmissionOutbox();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const mounted = useRef(true);
  const lease = useRef(getAuthLease()).current;
  const active = () => mounted.current && isAuthLeaseCurrent(lease);
  const assertActive = () => { assertAuthLease(lease); if (!mounted.current) throw new SessionChangedError(); };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const submit = async (movementId: string, symptomsOnly = false) => {
    if (!active() || locked.current || !ready || !outbox.ready || !recording.ready || recording.phase === 'preparing') return;
    locked.current = true;
    setSaving(true);
    setError('');
    try {
      const capture = symptomsOnly ? null : recording.capture;
      const payload = snapshotSubmission<SessionInput>({
        request_id: draft.requestId,
        // The selected calendar date belongs to the record, not the video-copy timestamp.
        captured_at: toRecordDate(draft.capturedAt),
        // A recorded video fixes the movement; the setup always states it so the server can match them.
        movement_id: capture?.setup.movement_id ?? movementId,
        setup: { ...(capture?.setup ?? newAnalysisSetup(draft.setup)), movement_id: (capture?.setup.movement_id ?? movementId) as MovementId },
        video_id: capture?.video?.id ?? null,
        analysis_id: capture?.analysis?.id ?? null,
        symptoms: symptomsOnly && draft.symptoms.pain_onset ? { ...draft.symptoms, pain_onset: null } : draft.symptoms,
      }, draft.pendingSave);
      if (!isRecordDate(payload.captured_at) && !(draft.pendingSave && isLegacyRecordTimestamp(payload.captured_at))) {
        throw new Error('기록 날짜의 연도·월·일을 확인해 주세요.');
      }
      // Save all inputs before leaving. The outbox owns transfer and freezes the
      // fully linked HTTP body before its first server save (including retries).
      await outbox.enqueue(payload, capture, draft.pendingSave);
      assertActive();
      try {
        await recording.detach();
        assertActive();
        await reset();
      } catch {
        throw new Error('기록은 기기에 보관됐어요. 저장을 다시 누르면 입력 화면 정리를 마칠 수 있어요.');
      }
      assertActive();
      onSaved(null);
    } catch (reason) {
      if (!active()) return;
      if (active()) setError(errorMessage(reason));
    } finally {
      locked.current = false;
      if (active()) setSaving(false);
    }
  };
  return { saving, error: error || outbox.error, submit, ready: outbox.ready, queued: outbox.contains(draft.requestId) };
}
