import { GILL_ABDUCTION, GILL_FLEXION, type NormRow, type NormStats } from './rom-norms.ts';
import { GILL_EXTERNAL_ROTATION } from './rom-external-rotation-norms.ts';
import type { Analysis, MovementId, Side, Symptoms } from './types';

/**
 * Compare active movement with Gill 2020 age/sex/side statistics using the app's
 * shared display rules. These statistical boundaries are not validated clinical
 * cutoffs; passive range, strength tests and imaging are left to a clinician.
 */
export type RomSex = 'male' | 'female';
/** Gill Tables 1–3 cover all three movements; elevation-only checks stay separate. */
export type RomMovement = MovementId;
type ElevationMovement = Exclude<RomMovement, 'shoulder_external_rotation'>;
export type RomProfile = { birthYear: number; sex: RomSex };
/** `unrated`: no birth year/sex, so only age-independent checks apply. */
export type RomLevel = 'typical' | 'below' | 'low' | 'very_low' | 'unrated';
export type RomUrgency = 'none' | 'consult' | 'prompt';
export type RomFinding = { id: 'painful_arc' | 'stiffness' | 'weakness' | 'neck'; title: string; detail: string; evidence: string };
export type RomAssessment = {
  movement: RomMovement;
  side: Side;
  angle: number;
  /** Peer comparison; null when the member has not entered birth year and sex. */
  peer: { age: number; ageBand: string; norm: NormStats; z: number } | null;
  level: RomLevel;
  levelLabel: string;
  summary: string;
  functional: { required: number; met: boolean } | null;
  urgency: RomUrgency;
  urgencyLabel: string;
  urgencyReasons: string[];
  findings: RomFinding[];
  notes: string[];
};
export type RomInput = {
  movement: MovementId;
  side: Side;
  angle: number | null | undefined;
  profile: RomProfile | null | undefined;
  now?: Date;
  symptoms?: Partial<Symptoms> | null;
  /** Camera-vertical arm angle when the user marked pain onset (server observation). */
  painOnsetAngle?: number | null;
  /** The other elevation movement's recent angle on the same side. */
  other?: { movement: MovementId; angle: number } | null;
  /** Comfortable-range recordings are pain-limited, not maximal effort. */
  comfortRange?: boolean;
};

export const MIN_BIRTH_YEAR = 1900;
/** Functional range for daily tasks (Namdari et al. 2012, J Shoulder Elbow Surg). */
export const FUNCTIONAL_DEG: Record<ElevationMovement, number> = { shoulder_flexion: 121, shoulder_abduction: 128 };
/** Common working cutoff below which active elevation is "pseudoparalytic" (shoulder height). */
export const SHOULDER_HEIGHT_DEG = 90;
export const SEVERE_LIMIT_DEG = 45;
export const PAINFUL_ARC: [number, number] = [60, 120];
/** Stiffness criteria used in frozen-shoulder studies: flexion ≤100° (Yoo), abduction ≤90° (Robinson), both ≤120° (Mansat/Watson). */
export const STIFF_SINGLE: Record<ElevationMovement, number> = { shoulder_flexion: 100, shoulder_abduction: 90 };
export const STIFF_BOTH_DEG = 120;

const MOVEMENT_LABEL: Record<RomMovement, string> = { shoulder_flexion: '앞으로 들기', shoulder_abduction: '옆으로 들기', shoulder_external_rotation: '외회전' };

/**
 * Camera-vertical elevation is the only app angle comparable with gravity-referenced
 * norms; historical relative angles are excluded. Comfort captures fall back to the observed peak.
 */
export function elevationAngle(analysis?: Analysis | null): number | null {
  const result = analysis?.status === 'completed' ? analysis.result : null;
  if (!result) return null;
  const metric = result.metrics.arm_elevation_deg;
  if (metric && metric.quality.status !== 'unavailable') { const value = finiteOrNull(metric.value); if (value !== null) return value; }
  const observed = result.observed_motion;
  // External-rotation observations use a forearm projection, not camera-vertical elevation.
  if (!observed || !('status' in observed) || observed.status === 'unavailable') return null;
  return finiteOrNull(observed.max_angle_deg);
}

export function ageFromBirthYear(birthYear: number, now = new Date()): number {
  return now.getFullYear() - birthYear;
}

export function isValidProfile(profile: unknown, now = new Date()): profile is RomProfile {
  const value = profile as RomProfile | null;
  return !!value && (value.sex === 'male' || value.sex === 'female') && Number.isInteger(value.birthYear)
    && value.birthYear >= MIN_BIRTH_YEAR && value.birthYear <= now.getFullYear();
}

export function isRomMovement(movement: unknown): movement is RomMovement {
  return movement === 'shoulder_flexion' || movement === 'shoulder_abduction' || movement === 'shoulder_external_rotation';
}

export function normFor(movement: RomMovement, sex: RomSex, age: number, side: Side): { row: NormRow; stats: NormStats; clamped: boolean } {
  const table = movement === 'shoulder_external_rotation' ? GILL_EXTERNAL_ROTATION
    : movement === 'shoulder_abduction' ? GILL_ABDUCTION : GILL_FLEXION;
  const rows = table.filter(row => row.sex === sex);
  const clamped = age < rows[0].minAge;
  const row = clamped ? rows[0] : rows.find(item => age >= item.minAge && (item.maxAge === null || age <= item.maxAge)) ?? rows[rows.length - 1];
  return { row, stats: row[side], clamped };
}

function ageBandLabel(row: NormRow): string {
  return row.maxAge === null ? `${row.minAge}세 이상` : `${row.minAge}–${row.maxAge}세`;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Highest shoulder pain the user reported for this recording (0–10), or null when unanswered. */
export function shoulderPainLevel(symptoms?: Partial<Symptoms> | null): number | null {
  if (!symptoms) return null;
  const scores = [symptoms.pain_after, symptoms.pain_during].map(finiteOrNull).filter((value): value is number => value !== null);
  if (scores.length) return Math.max(...scores);
  if (symptoms.shoulder_pain === false) return 0;
  return null;
}

export function assessRom(input: RomInput): RomAssessment | null {
  const now = input.now ?? new Date();
  const angle = finiteOrNull(input.angle);
  const { movement, side, symptoms } = input;
  if (angle === null || !isRomMovement(movement)) return null;
  const elevation = movement !== 'shoulder_external_rotation';
  const profile = isValidProfile(input.profile, now) ? input.profile : null;
  const norm = profile ? normFor(movement, profile.sex, ageFromBirthYear(profile.birthYear, now), side) : null;
  const stats = norm?.stats;
  const level: RomLevel = elevation && angle < SHOULDER_HEIGHT_DEG ? 'very_low'
    : !stats ? 'unrated'
    : angle < stats.mean - 2 * stats.sd ? 'low'
    : angle < stats.q1 ? 'below' : 'typical';
  const peerLabel = norm && profile ? `${ageBandLabel(norm.row)} ${profile.sex === 'male' ? '남성' : '여성'}` : '';
  const levelLabel = { typical: '또래 일반 범위', below: '또래보다 다소 낮음', low: '또래보다 많이 낮음', very_low: '어깨 높이 미만', unrated: '또래 비교 전' }[level];
  const summary = !stats ? (level === 'very_low' ? '팔이 어깨 높이(90°)까지 올라가지 않았어요.' : '') : {
    typical: `${peerLabel} 일반인 중 가운데 절반 이상의 범위(${stats.q1.toFixed(0)}° 이상)에 들어요.`,
    below: `${peerLabel} 일반인의 하위 25%(${stats.q1.toFixed(0)}° 미만)에 해당해요. 큰 이상은 아니지만 변화를 지켜보세요.`,
    low: elevation ? `${peerLabel} 일반인 평균(${stats.mean.toFixed(0)}°)보다 크게 낮아요. 일반인 대부분이 이보다 높이 올려요.`
      : `${peerLabel} 일반인 평균(${stats.mean.toFixed(0)}°)보다 외회전 각도가 크게 낮아요.`,
    very_low: `팔이 어깨 높이(90°)까지 올라가지 않았어요. ${peerLabel} 평균은 ${stats.mean.toFixed(0)}°예요.`,
    unrated: '',
  }[level];
  const required = movement !== 'shoulder_external_rotation' ? FUNCTIONAL_DEG[movement] : null;

  const pain = shoulderPainLevel(symptoms);
  const painful = pain !== null && pain >= 1;
  const stopReason = symptoms?.stop_reason ?? null;
  const findings: RomFinding[] = [];
  const onset = finiteOrNull(input.painOnsetAngle);
  if (elevation && onset !== null && onset >= PAINFUL_ARC[0] && onset <= PAINFUL_ARC[1]) {
    findings.push({
      id: 'painful_arc', title: '회전근개 질환·어깨 충돌증후군 가능성',
      detail: `팔을 ${onset.toFixed(0)}°쯤 올릴 때 통증이 시작됐어요. 60–120° 구간의 통증(통증 호)은 어깨 힘줄이 뼈 사이에 끼이거나 손상됐을 때 자주 나타나요.`,
      evidence: 'Park 2005(JBJS), Michener 2009(Arch Phys Med Rehabil)',
    });
  }
  const otherStiff = elevation && input.other && input.other.movement !== 'shoulder_external_rotation'
    && input.other.movement !== movement && input.other.angle <= STIFF_BOTH_DEG && angle <= STIFF_BOTH_DEG;
  if (movement !== 'shoulder_external_rotation' && painful && (angle <= STIFF_SINGLE[movement] || otherStiff)) {
    findings.push({
      id: 'stiffness', title: '오십견(유착성 관절낭염) 등 관절이 굳는 질환 가능성',
      detail: otherStiff
        ? `앞으로 들기와 옆으로 들기가 모두 ${STIFF_BOTH_DEG}° 이하이고 통증이 있어요. 여러 방향이 함께 제한되는 것은 관절이 굳을 때의 특징이에요.`
        : `통증과 함께 ${MOVEMENT_LABEL[movement]}가 ${STIFF_SINGLE[movement]}° 이하로 제한됐어요. ${movement === 'shoulder_flexion' ? '옆으로 들기도' : '앞으로 들기도'} 촬영하면 여러 방향 제한 여부를 함께 볼 수 있어요.`,
      evidence: 'Kelley 2013(JOSPT 가이드라인), 오십견 진단 기준 연구(Yoo·Robinson·Mansat·Watson)',
    });
  }
  if (elevation && angle < SHOULDER_HEIGHT_DEG && (stopReason === 'weakness' || (pain !== null && pain <= 3))) {
    findings.push({
      id: 'weakness', title: '회전근개 파열 등 근력 문제 가능성',
      detail: '통증이 심하지 않은데도 팔이 어깨 높이까지 올라가지 않으면 힘줄 파열로 힘이 빠졌을 수 있어요. 다른 사람이 들어 줄 때 올라가는지 진찰로 확인해야 해요.',
      evidence: '가성마비 정의(능동 거상 90° 미만, 수동 범위 유지) 문헌',
    });
  }
  if (symptoms?.arm_tingling === true || symptoms?.neck_pain === true || stopReason === 'tingling') {
    findings.push({
      id: 'neck', title: '목(경추)에서 시작된 증상 가능성',
      detail: '팔 저림이나 목 통증이 함께 있으면 어깨가 아니라 목 신경 문제로 어깨·팔이 아플 수 있어요.',
      evidence: '일반적인 임상 감별 기준',
    });
  }

  const reasons: string[] = [];
  let urgency: RomUrgency = 'none';
  if (elevation && angle < SEVERE_LIMIT_DEG) reasons.push(`팔이 ${SEVERE_LIMIT_DEG}°도 올라가지 않았어요.`);
  if (stopReason === 'weakness') reasons.push('힘이 빠져서 동작을 멈췄다고 기록했어요.');
  if (stopReason === 'tingling') reasons.push('저림 때문에 동작을 멈췄다고 기록했어요.');
  if (pain !== null && pain >= 7) reasons.push(`어깨 통증이 ${pain}점으로 심해요.`);
  if (reasons.length) urgency = 'prompt';
  else {
    if (level === 'very_low' || level === 'low') reasons.push(`${MOVEMENT_LABEL[movement]} 각도가 ${level === 'very_low' ? '어깨 높이에 못 미쳐요' : '또래보다 많이 낮아요'}.`);
    if (findings.some(item => item.id !== 'neck')) reasons.push('특정 질환을 의심할 만한 양상이 있어요.');
    if (painful && pain! >= 4 && level === 'below') reasons.push(`통증(${pain}점)과 함께 각도가 또래보다 낮아요.`);
    if (reasons.length) urgency = 'consult';
  }
  const urgencyLabel = { none: '지금 급한 진료 신호는 없어요', consult: '정형외과·재활의학과 진료를 권해요', prompt: '가능한 빨리 진료를 받아 보세요' }[urgency];

  const notes: string[] = [];
  if (norm?.clamped) notes.push(`${norm.row.minAge}세 미만 자료가 없어 ${ageBandLabel(norm.row)} 기준과 비교했어요.`);
  if (input.comfortRange) notes.push('편안한 범위까지만 올린 촬영이라 최대로 올린 각도보다 낮게 나올 수 있어요.');
  if (urgency === 'none') notes.push('통증이 2주 넘게 이어지거나 점점 심해지면 진료를 받아 보세요.');
  notes.push('넘어지거나 부딪힌 뒤 갑자기 팔을 못 들거나, 팔 감각이 떨어지고 심하게 붓는다면 바로 응급 진료를 받으세요.');

  return {
    movement, side, angle, level, levelLabel, summary,
    peer: norm && profile ? { age: ageFromBirthYear(profile.birthYear, now), ageBand: peerLabel, norm: norm.stats, z: (angle - norm.stats.mean) / norm.stats.sd } : null,
    functional: required === null ? null : { required, met: angle >= required }, urgency, urgencyLabel, urgencyReasons: reasons, findings, notes,
  };
}
