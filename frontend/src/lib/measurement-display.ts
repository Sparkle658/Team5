import type { Analysis, Session } from './types';

export const metricNames: Record<string, string> = {
  external_rotation_deg: '능동 외회전각 · 반복 최대각 평균',
  arm_trunk_angle_deg: '팔–몸통 각도',
  trunk_tilt_deg: '몸통 전체 기울기',
  head_trunk_angle_deg: '머리–몸통 상대 기울기',
  arm_elevation_deg: '팔 거상각',
  elbow_angle_deg: '팔꿈치 각도',
  shoulder_rise_ratio: '어깨 상승 · 기준 표식 간격 대비',
};

export function isExternalRotationAnalysis(analysis?: Analysis | null): boolean {
  return analysis?.result?.versions.metric === 'external-rotation-2d-v1'
    || analysis?.result?.versions.protocol === 'upper-body-front-external-rotation-v1';
}

export function isUpperBodyMetric(version?: string): boolean {
  return version === 'upper-body-2d-v2' || version === 'upper-body-2d-raised-raw-v1' || version === 'upper-body-2d-comfort-raw-v1';
}

/** Select by measurement definition, never replace a failed relative angle with a global angle. */
export function armMetricKey(record?: Session | null): string {
  if (isExternalRotationAnalysis(record?.analysis) || record?.movement_id === 'shoulder_external_rotation' || record?.setup.movement_id === 'shoulder_external_rotation') return 'external_rotation_deg';
  const result = record?.analysis?.result;
  return isUpperBodyMetric(result?.versions.metric) && (result?.reference_mode ?? record?.setup.reference_mode ?? 'none') === 'none'
    ? 'arm_elevation_deg' : 'arm_trunk_angle_deg';
}

/** Metrics that need the thorax marker pair; marker-free v2 analyses never compute them. */
export const THORAX_METRIC_KEYS = ['arm_trunk_angle_deg', 'trunk_tilt_deg', 'head_trunk_angle_deg', 'shoulder_rise_ratio'];

/** v1 analyses used a shoulder–pelvis axis, so their trunk metrics are real values and stay visible. */
export function isMarkerFree(analysis?: Analysis | null, referenceMode?: string): boolean {
  const result = analysis?.result;
  if (result && !isUpperBodyMetric(result.versions.metric)) return false;
  return (result?.reference_mode ?? referenceMode ?? 'none') === 'none';
}

/** Hide marker-only metrics for marker-free recordings instead of listing them as unavailable. */
export function shownMetricKeys(keys: string[], analysis?: Analysis | null, referenceMode?: string): string[] {
  if (isExternalRotationAnalysis(analysis)) return keys.filter(key => key === 'external_rotation_deg');
  const applicable = keys.filter(key => key !== 'external_rotation_deg');
  return isMarkerFree(analysis, referenceMode) ? applicable.filter(key => !THORAX_METRIC_KEYS.includes(key)) : applicable;
}

export function metricLabel(key: string, analysis?: Analysis | null): string {
  // Front-view abduction reuses the camera-vertical arm angle; it is the abduction angle there.
  if (key === 'arm_elevation_deg' && analysis?.result?.versions.protocol === 'upper-body-front-abduction-v1') return '팔 외전각';
  if (isUpperBodyMetric(analysis?.result?.versions.metric)) {
    const labels: Record<string, string> = {
      arm_trunk_angle_deg: '팔–흉곽 표식축 각도',
      trunk_tilt_deg: '흉곽 표식축 기울기',
      head_trunk_angle_deg: '머리–흉곽 표식축 상대 기울기',
    };
    if (labels[key]) return labels[key];
  }
  return metricNames[key] || key;
}

export function formatMetric(value: number | null | undefined, unit = 'deg'): string {
  if (value == null || !Number.isFinite(value)) return '측정 불가';
  return unit === 'ratio' ? `${value.toFixed(3)}배` : `${value.toFixed(1)}°`;
}
