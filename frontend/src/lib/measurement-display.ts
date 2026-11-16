import type { Analysis, Session } from './types';

export const metricNames: Record<string, string> = {
  external_rotation_deg: '능동 외회전각 · 반복 최대각 평균',
  arm_trunk_angle_deg: '팔–몸통 각도',
  trunk_tilt_deg: '몸통 전체 기울기',
  head_trunk_angle_deg: '머리–몸통 상대 기울기',
  arm_elevation_deg: '팔 거상각',
  elbow_angle_deg: '팔꿈치 각도',
  shoulder_rise_ratio: '어깨 상승 비율 · 이전 기록',
};

export function isExternalRotationAnalysis(analysis?: Analysis | null): boolean {
  return ['external-rotation-2d-v1', 'external-rotation-2d-v2', 'external-rotation-2d-v3', 'external-rotation-2d-v4'].includes(analysis?.result?.versions.metric ?? '')
    || analysis?.result?.versions.protocol === 'upper-body-front-external-rotation-v1';
}

/** A lower observed angle cannot stand in for a peak the analysis could not measure. */
export function externalRotationAttemptPeak(attempt: { peak_angle_deg: number | null; peak_measurable?: boolean }): number | null {
  return attempt.peak_measurable === false ? null : attempt.peak_angle_deg;
}

export function isUpperBodyMetric(version?: string): boolean {
  return version === 'upper-body-2d-v2' || version === 'upper-body-2d-raised-raw-v1' || version === 'upper-body-2d-comfort-raw-v1';
}

/** Select by measurement definition, never replace a failed relative angle with a global angle. */
export function armMetricKey(record?: Session | null): string {
  if (isExternalRotationAnalysis(record?.analysis) || record?.movement_id === 'shoulder_external_rotation' || record?.setup.movement_id === 'shoulder_external_rotation') return 'external_rotation_deg';
  const result = record?.analysis?.result;
  if (!result) return record?.setup.reference_mode === 'aruco_pair' ? 'arm_trunk_angle_deg' : 'arm_elevation_deg';
  return isUpperBodyMetric(result?.versions.metric) && (result?.reference_mode ?? record?.setup.reference_mode ?? 'none') === 'none'
    ? 'arm_elevation_deg' : 'arm_trunk_angle_deg';
}

/** Relative metrics remain readable in historical results only. */
export const HISTORICAL_RELATIVE_METRICS = ['arm_trunk_angle_deg', 'trunk_tilt_deg', 'head_trunk_angle_deg', 'shoulder_rise_ratio'];

/** v1 analyses used a shoulder–pelvis axis, so their trunk metrics are real values and stay visible. */
export function usesCameraVertical(analysis?: Analysis | null, referenceMode?: string): boolean {
  const result = analysis?.result;
  if (result && !isUpperBodyMetric(result.versions.metric)) return false;
  return (result?.reference_mode ?? referenceMode ?? 'none') === 'none';
}

/** Current video analyses show their two metrics; historical relative results retain their values. */
export function shownMetricKeys(keys: string[], analysis?: Analysis | null, referenceMode?: string): string[] {
  if (isExternalRotationAnalysis(analysis)) return keys.filter(key => key === 'external_rotation_deg');
  const applicable = keys.filter(key => key !== 'external_rotation_deg');
  return usesCameraVertical(analysis, referenceMode) ? applicable.filter(key => !HISTORICAL_RELATIVE_METRICS.includes(key)) : applicable;
}

export function metricLabel(key: string, analysis?: Analysis | null): string {
  if (key === 'external_rotation_deg' && analysis?.result?.versions.metric === 'external-rotation-2d-v4') return '능동 외회전각 · 관측 최대각 평균';
  // Front-view abduction reuses the camera-vertical arm angle; it is the abduction angle there.
  if (key === 'arm_elevation_deg' && analysis?.result?.versions.protocol === 'upper-body-front-abduction-v1') return '팔 외전각';
  if (isUpperBodyMetric(analysis?.result?.versions.metric)) {
    const labels: Record<string, string> = {
      arm_trunk_angle_deg: '팔–표면 기준축 각도 · 이전 기록',
      trunk_tilt_deg: '표면 기준축 기울기 · 이전 기록',
      head_trunk_angle_deg: '머리–표면 기준축 상대 기울기 · 이전 기록',
    };
    if (labels[key]) return labels[key];
  }
  return metricNames[key] || key;
}

export function formatMetric(value: number | null | undefined, unit = 'deg'): string {
  if (value == null || !Number.isFinite(value)) return '측정 불가';
  return unit === 'ratio' ? `${value.toFixed(3)}배` : `${value.toFixed(1)}°`;
}
