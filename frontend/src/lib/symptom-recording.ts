import type { AfterPainSource, BeforePainSource, CompletionStatus, PainPhase, PreRecordingPain, Symptoms, PainOnset } from './types';

export const painPhaseOptions = [
  { value: 'raising', label: '올릴 때' },
  { value: 'top', label: '가장 높이 들었을 때' },
  { value: 'lowering', label: '내릴 때' },
  { value: 'after_movement', label: '동작 후' },
  { value: 'none', label: '통증 없었음' },
] as const;

export function painPhaseOptionsFor(movementId?: string) {
  const labels: Record<string, string> = { raising: '바깥으로 돌릴 때', top: '가장 바깥 지점', lowering: '돌아올 때' };
  return movementId === 'shoulder_external_rotation'
    ? painPhaseOptions.map(option => ({ ...option, label: labels[option.value] ?? option.label }))
    : painPhaseOptions;
}

export const painDurationOptions = [
  { value: 'none', label: '동작 후 통증 없음' },
  { value: 'under_1_min', label: '1분 미만' },
  { value: '1_to_10_min', label: '1분 이상~10분 이하' },
  { value: '10_to_30_min', label: '10분 초과~30분 이하' },
  { value: 'over_30_min', label: '30분 초과' },
  { value: 'ongoing', label: '지금도 계속됨' },
  { value: 'unknown', label: '잘 모르겠음' },
] as const;

export const completionOptions = [
  { value: 'completed', label: '계획한 동작을 마침' },
  { value: 'stopped', label: '도중에 중단함' },
] as const;

export const stopReasonOptions = [
  { value: 'pain', label: '통증' },
  { value: 'tingling', label: '저림' },
  { value: 'weakness', label: '힘이 빠짐' },
  { value: 'fatigue', label: '피로' },
  { value: 'technical', label: '촬영·기기 문제' },
  { value: 'other', label: '기타' },
] as const;

export function painSourceLabel(source?: BeforePainSource | AfterPainSource | null): string {
  if (source === 'before_recording') return '촬영 전 입력';
  if (source === 'after_recording') return '촬영 후 입력';
  if (source === 'recalled') return '당시 상태를 회상해 입력';
  return '입력 시점 미확인';
}

/** Fresh drafts only: never backfill provenance or alter an existing retry body. */
export function newSymptoms(): Symptoms {
  return {
    shoulder_pain: null,
    shoulder_pain_before: null,
    other_pain_location: '',
    other_pain_score: null,
    pain_before: null,
    pain_before_recorded_at: null,
    pain_before_source: null,
    pain_during: null,
    pain_onset: null,
    pain_after: null,
    pain_after_recorded_at: null,
    pain_after_source: null,
    pain_phases: [],
    pain_after_duration: null,
    completion_status: null,
    stop_reason: null,
    pain_regions: [],
    group_pain: {},
    neck_pain: null,
    arm_tingling: null,
    arm_tingling_score: null,
    situations: [],
    treatments: [],
    exercise: '',
    notes: '',
  };
}

/** Another attempt must not inherit the previous attempt's symptom response. */
export function clearPostRecordingSymptoms(symptoms: Symptoms): Symptoms {
  return {
    ...symptoms,
    shoulder_pain: null,
    other_pain_location: '',
    other_pain_score: null,
    group_pain: {},
    neck_pain: null,
    arm_tingling: null,
    arm_tingling_score: null,
    pain_during: null,
    pain_onset: null,
    pain_after: null,
    pain_after_recorded_at: null,
    pain_after_source: null,
    pain_phases: [],
    pain_after_duration: null,
    completion_status: null,
    stop_reason: null,
  };
}

/** A different/imported video has no association with the old before score. */
export function clearRecordingSymptoms(symptoms: Symptoms): Symptoms {
  return {
    ...clearPostRecordingSymptoms(symptoms),
    shoulder_pain_before: null,
    pain_before: null,
    pain_before_recorded_at: null,
    pain_before_source: null,
  };
}

function checkPain(value: number | null, label = '통증'): void {
  if (value !== null && (!Number.isInteger(value) || value < 0 || value > 10)) {
    throw new RangeError(`${label} 값은 0~10 정수 또는 미입력이어야 합니다.`);
  }
}

function checkTimestamp(value: string): void {
  if (!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(new Date(value).getTime())) {
    throw new RangeError('통증 입력 시각에는 유효한 날짜·시간과 시간대가 필요합니다.');
  }
}

/** Explicit presence survives remounts; old snapshots derive it from their score. */
export function preRecordingPainPresence(snapshot: PreRecordingPain | null | undefined): boolean | null {
  if (!snapshot) return null;
  if (snapshot.present !== undefined) return typeof snapshot.present === 'boolean' ? snapshot.present : null;
  const score = snapshot.pain;
  return score !== null && Number.isInteger(score) && score >= 0 && score <= 10 ? score > 0 : null;
}

/** Choosing presence opens a scale without creating a numeric observation. */
export function setPreRecordingPainPresence(
  snapshot: PreRecordingPain | null | undefined,
  present: boolean | null,
  recordedAt = new Date().toISOString(),
): PreRecordingPain {
  if (present === null) return { present: null, pain: null, recordedAt: null };
  checkTimestamp(recordedAt);
  if (present === false) return { present: false, pain: 0, recordedAt };
  const score = snapshot?.pain ?? null;
  checkPain(score);
  if (score !== null && score > 0) {
    const previousTime = snapshot?.recordedAt;
    if (previousTime) checkTimestamp(previousTime);
    return { present: true, pain: score, recordedAt: previousTime ?? recordedAt };
  }
  return { present: true, pain: null, recordedAt };
}

/** Only a deliberate scale selection supplies a score and its observation time. */
export function setPreRecordingPainScore(
  _snapshot: PreRecordingPain | null | undefined,
  score: number | null,
  recordedAt = new Date().toISOString(),
): PreRecordingPain {
  checkPain(score);
  if (score === null) return { present: null, pain: null, recordedAt: null };
  checkTimestamp(recordedAt);
  return { present: score > 0, pain: score, recordedAt };
}

/** Only a snapshot made for this camera attempt can supply a direct before score. */
export function bindRecordingSymptoms(
  symptoms: Symptoms,
  preRecording: PreRecordingPain | null | undefined,
  source: 'camera' | 'library',
): Symptoms {
  const cleared = clearRecordingSymptoms(symptoms);
  if (source !== 'camera' || !preRecording || !preRecording.recordedAt) return cleared;
  try {
    checkPain(preRecording.pain);
    checkTimestamp(preRecording.recordedAt);
    if (preRecording.present !== undefined && preRecording.present !== null && typeof preRecording.present !== 'boolean') return cleared;
  } catch {
    // Invalid/legacy snapshots cannot establish when this assessment was made.
    return cleared;
  }
  const present = preRecordingPainPresence(preRecording);
  if (preRecording.pain === null) {
    return present === true ? { ...cleared, shoulder_pain_before: true } : cleared;
  }
  if (present !== (preRecording.pain > 0)) return cleared;
  return setBeforePain(cleared, preRecording.pain, 'before_recording', preRecording.recordedAt);
}

export function setBeforePain(
  symptoms: Symptoms,
  value: number | null,
  source: BeforePainSource,
  recordedAt = new Date().toISOString(),
): Symptoms {
  checkPain(value);
  if (value !== null) checkTimestamp(recordedAt);
  return {
    ...symptoms,
    pain_before: value,
    shoulder_pain_before: value === null ? null : value > 0,
    pain_before_recorded_at: value === null ? null : recordedAt,
    pain_before_source: value === null ? null : source,
  };
}

export function setAfterPain(
  symptoms: Symptoms,
  value: number | null,
  source: AfterPainSource,
  recordedAt = new Date().toISOString(),
): Symptoms {
  checkPain(value);
  if (value !== null) checkTimestamp(recordedAt);
  return {
    ...symptoms,
    pain_after: value,
    shoulder_pain: value === null ? null : value > 0,
    pain_after_recorded_at: value === null ? null : recordedAt,
    pain_after_source: value === null ? null : source,
  };
}

/** Legacy scores imply presence without changing the stored record. */
export function shoulderPainPresence(symptoms: Symptoms): boolean | null {
  return symptoms.shoulder_pain ?? (symptoms.pain_after == null ? null : symptoms.pain_after > 0);
}

/** Presence alone must not invent a score or an assessment timestamp. */
export function setShoulderPainPresence(
  symptoms: Symptoms,
  present: boolean | null,
  source: AfterPainSource,
): Symptoms {
  if (present === true) {
    const next = symptoms.pain_after != null && symptoms.pain_after > 0
      ? symptoms : setAfterPain(symptoms, null, source);
    return { ...next, shoulder_pain: true };
  }
  return setAfterPain(symptoms, present === false ? 0 : null, source);
}

export function setNeckPainPresence(symptoms: Symptoms, present: boolean | null): Symptoms {
  return {
    ...symptoms,
    neck_pain: present,
    group_pain: present === true ? symptoms.group_pain
      : Object.fromEntries(Object.entries(symptoms.group_pain).filter(([group]) => group !== 'neck')),
  };
}

/** Presence opens the severity input; older boolean-only records remain unscored. */
export function setArmTinglingPresence(symptoms: Symptoms, present: boolean | null): Symptoms {
  if (present !== true) return setArmTinglingScore(symptoms, present === false ? 0 : null);
  const score = symptoms.arm_tingling_score ?? null;
  checkPain(score, '팔 저림 강도');
  return { ...symptoms, arm_tingling: true, arm_tingling_score: score !== null && score > 0 ? score : null };
}

/** Only an explicit score or absence response establishes a numeric severity. */
export function setArmTinglingScore(symptoms: Symptoms, score: number | null): Symptoms {
  checkPain(score, '팔 저림 강도');
  return { ...symptoms, arm_tingling: score === null ? null : score > 0, arm_tingling_score: score };
}

/** Empty means unanswered; an explicit 'none' cannot coexist with pain phases. */
export function togglePainPhase(symptoms: Symptoms, phase: PainPhase): Symptoms {
  const current = symptoms.pain_phases ?? [];
  const next = current.includes(phase)
    ? current.filter(value => value !== phase)
    : phase === 'none' ? ['none'] as PainPhase[] : [...current.filter(value => value !== 'none'), phase];
  return { ...symptoms, pain_phases: next, ...(next.includes('none') ? { pain_onset: null } : {}) };
}

export function setCompletionStatus(symptoms: Symptoms, status: CompletionStatus | null): Symptoms {
  return { ...symptoms, completion_status: status, stop_reason: status === 'stopped' ? symptoms.stop_reason ?? null : null };
}


/** A reviewed onset belongs to exactly one video, independent of analysis retries. */
export function setPainOnset(symptoms: Symptoms, onset: PainOnset | null): Symptoms {
  if (onset && (!onset.video_id || !Number.isFinite(onset.time_s) || onset.time_s < 0 || onset.time_s > 60 || onset.source !== 'video_review')) {
    throw new RangeError('영상의 통증 시작 시점을 확인해 주세요.');
  }
  if (onset) checkTimestamp(onset.reported_at);
  return { ...symptoms, pain_onset: onset, ...(onset ? { pain_phases: (symptoms.pain_phases ?? []).filter(item => item !== 'none') } : {}) };
}

/** An unknown onset is unanswered, never an implicit zero-pain response. */
export function setPainOnsetResponse(symptoms: Symptoms, response: 'none' | 'unknown'): Symptoms {
  return {
    ...symptoms,
    pain_onset: null,
    pain_phases: response === 'none' ? ['none'] : (symptoms.pain_phases ?? []).filter(phase => phase !== 'none'),
  };
}
