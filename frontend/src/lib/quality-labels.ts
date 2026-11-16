const reasons: Record<string, string> = {
  external_rotation_geometry_too_small: '추정한 팔 길이 또는 어깨 너비가 작아 외회전각을 계산하지 못함',
  external_rotation_projection_out_of_domain: '추정한 팔 위치·길이의 비율이 계산 범위를 벗어남',
  external_rotation_forearm_not_horizontal: '추정한 아래팔 위치에서 수평 조건을 확인하지 못함',
  external_rotation_reference_arm_not_hanging: '기준으로 쓰는 반대 팔을 아래로 내린 자세가 확인되지 않음',
  external_rotation_upperarm_not_at_side: '추정한 위팔 위치에서 옆구리에 붙인 자세를 확인하지 못함',
  external_rotation_upperarm_not_down: '추정한 팔꿈치가 어깨 아래에 있지 않음',
  external_rotation_shoulders_or_camera_tilted: '추정한 어깨선이 수평 조건을 벗어남',
  external_rotation_front_view_not_established: '정면 촬영 조건이 충분히 확인되지 않음',
  external_rotation_tracking_gap: '외회전 중 관절 위치 또는 영상 시각이 연속으로 확인되지 않음',
  external_rotation_invalid_frame_in_attempt: '반복 중 관절 위치나 자세 조건으로 각도를 계산하지 못한 구간이 있음',
  external_rotation_return_not_observed: '처음 자세로 돌아오는 구간이 없어 부분 동작으로 기록함',
  external_rotation_no_completed_repetitions: '대표각 계산에 사용할 수 있는 완료 반복이 없음',
  external_rotation_fewer_than_three_repetitions: '각도를 계산한 완료 반복이 3회 미만이어서 문헌 기준과 비교하지 않음',
  external_rotation_unrepresentative_repetitions: '큰 동작이 제외되어 작은 동작만으로 대표 각도를 계산하지 않음',
  external_rotation_peak_not_measurable: '동작은 확인됐지만 최대각을 계산하지 못한 구간이 있음',
  external_rotation_angle_samples_missing: '동작 중 일부 구간의 각도를 계산하지 못함',
  external_rotation_minor_movement: '주요 반복보다 작은 움직임으로 별도 기록함',
  external_rotation_motion_too_brief: '움직임이 너무 짧아 완료 반복에서 제외함',
  external_rotation_bridged_geometry_gap: '순간적으로 자세 조건을 확인하지 못한 구간을 제외하고 관찰된 동작을 연결함',
  external_rotation_incomplete_larger_attempt: '더 큰 미완료 동작이 있어 완료 반복 평균을 문헌 기준과 비교하지 않음',
  external_rotation_setup_not_confirmed: '외회전 시작 자세의 사용자 확인 기록이 없음',
  external_rotation_camera_metadata_missing: '촬영 카메라·좌우 반전 정보가 확인되지 않음',
  not_applicable: '이 동작에서 계산하지 않는 지표',
  tracking_lost: '분석 대상 추적 소실',
  multiple_people: '여러 사람이 보여 분석 대상이 불명확함',
  person_missing: '사람이 검출되지 않은 구간 있음',
  invalid_person_box: '사람 영역을 안정적으로 검출하지 못함',
  degenerate_body_axis: '몸통 기준축을 안정적으로 계산할 수 없음',
  'timestamp_gap_at_least_0.5_seconds': '영상 시각 간격이 0.5초 이상 끊긴 구간 있음',
  degenerate_joint_vector: '관절 위치가 겹쳐 각도를 계산할 수 없음',
  baseline_missing_or_not_still: '처음 3초의 기준 자세가 부족하거나 움직임이 큼',
  missing_near_peak: '팔 최대 거상 부근에 검출 누락 있음',
  missing_at_peak: '팔 최대 거상 시점의 관절이 보이지 않음',
  insufficient_valid_duration: '유효 분석 구간이 70% 미만임',
  limited_valid_duration: '유효 분석 구간이 90% 미만임',
  no_valid_repetitions: '유효하게 완료된 반복이 없음',
  fewer_than_three_repetitions: '유효 반복이 3회 미만임',
  'tracking_gap_at_least_0.5_seconds': '반복 중 0.5초 이상 검출 누락',
  'movement_shorter_than_0.5_seconds': '반복 수행 시간이 0.5초 미만',
  incomplete_repetition: '시작 자세로 돌아오는 반복이 완료되지 않음',
  raised_baseline_missing_or_not_still: '처음 3초의 팔을 올린 기준 자세가 부족하거나 움직임이 큼',
  lowered_position_not_reached: '팔을 내린 위치까지 도달하지 않아 반복에서 제외함',
  repetition_range_not_reached: '반복 판정 범위에 도달하지 않음',
  insufficient_observed_samples: '연속으로 확인된 팔 위치가 부족해 각도를 계산하지 못함',
  partial_motion_retained: '완료하지 못한 동작도 관찰된 범위까지 기록함',
  recording_ended_before_return: '시작 위치로 돌아오기 전에 영상이 끝나 부분 동작으로 기록함',
  return_not_observed: '시작 위치로 돌아오기 전에 다시 올린 동작을 나누어 기록함',
  tracking_gap: '팔 위치 검출이 끊겨 연결하지 않고 구간을 나누어 기록함',
  insufficient_phase_samples: '이 구간에 연속으로 확인된 팔 위치가 부족함',
  missing_phase_samples: '이 구간에 팔 위치 검출 누락이 있음',
  timestamp_gap: '영상 시각 간격이 끊겨 구간 시간을 계산하지 못함',
  angle_band_not_reached: '해당 각도 구간은 관찰되지 않음',
  insufficient_phase_duration: '이 구간의 시간을 계산할 수 없음',
};
const parts: Record<string, string> = {
  ear: '귀', shoulder: '어깨', elbow: '팔꿈치', hip: '골반', wrist: '손목',
};
const suffixes: Record<string, string> = {
  _missing_or_occluded: '가려졌거나 검출되지 않음',
  _outside_frame: '영상 밖에 있음',
  _near_frame_edge: '영상 가장자리에 가까움',
};
export type CaptureBlocker = { id: string; title: string; action: string };

// Root causes the person filming can fix, highest priority first. Downstream
// consequences (short valid duration, missing repetitions) rank below their causes.
const blockerRules: [CaptureBlocker, (reason: string) => boolean][] = [
  [{ id: 'no_person', title: '사람이 화면에 보이지 않았어요', action: '렌즈가 가려지지 않았는지, 방이 충분히 밝은지 확인하고 상체 전체가 화면 안에 들어오게 서 주세요.' },
    reason => reason === 'person_missing' || reason === 'invalid_person_box'],
  [{ id: 'other_people', title: '다른 사람이나 사람 모양의 물체가 함께 보였어요', action: '화면에 혼자 서고, 뒤쪽에 걸린 옷·거울·포스터가 보이지 않는 곳에서 촬영해 주세요.' },
    reason => reason === 'multiple_people' || reason === 'tracking_lost'],
  [{ id: 'out_of_frame', title: '팔이나 머리가 화면 밖으로 나갔어요', action: '한 걸음 뒤로 물러나, 팔을 끝까지 들어도 손끝이 화면 안에 있게 해 주세요.' },
    reason => reason.endsWith('_outside_frame') || reason.endsWith('_near_frame_edge')],
  [{ id: 'occluded', title: '측정하는 팔이 잘 보이지 않았어요', action: '측정할 팔이 카메라 쪽으로 오게 정측면으로 서고, 몸이나 옷에 팔이 가려지지 않게 해 주세요.' },
    reason => reason.endsWith('_missing_or_occluded') || ['missing_at_peak', 'missing_near_peak', 'degenerate_joint_vector'].includes(reason)],
  [{ id: 'baseline', title: '처음 정지 자세가 충분히 찍히지 않았어요', action: '녹화가 시작되면 안내받은 시작 자세에서 3초 동안 멈춰 주세요.' },
    reason => ['baseline_missing_or_not_still', 'raised_baseline_missing_or_not_still'].includes(reason)],
  [{ id: 'repetitions', title: '팔 들기 동작이 충분히 잡히지 않았어요', action: '안내 음성에 맞춰 편안한 범위에서 팔을 충분히 올렸다가 끝까지 내려 주세요.' },
    reason => ['no_valid_repetitions', 'fewer_than_three_repetitions', 'incomplete_repetition', 'repetition_range_not_reached', 'movement_shorter_than_0.5_seconds', 'lowered_position_not_reached'].includes(reason)],
];

const genericBlocker: CaptureBlocker = { id: 'generic', title: '분석에 쓸 수 있는 구간이 부족했어요', action: '촬영 안내대로 다시 찍어 주세요.' };

// In the comfortable-range protocol, an early stop or partial cycle is useful
// evidence. Neither should instruct a person to repeat a painful movement.
const retainedMotionReasons = new Set(['partial_motion_retained', 'recording_ended_before_return', 'return_not_observed']);
const optionalComfortReasons = new Set(['baseline_missing_or_not_still', 'raised_baseline_missing_or_not_still',
  'no_valid_repetitions', 'fewer_than_three_repetitions', 'incomplete_repetition', 'repetition_range_not_reached',
  'movement_shorter_than_0.5_seconds', 'lowered_position_not_reached']);

const externalPostureReasons = new Set(['external_rotation_forearm_not_horizontal',
  'external_rotation_reference_arm_not_hanging', 'external_rotation_upperarm_not_at_side',
  'external_rotation_shoulders_or_camera_tilted', 'external_rotation_front_view_not_established']);
const externalCoordinateReasons = new Set(['external_rotation_geometry_too_small',
  'external_rotation_projection_out_of_domain', 'external_rotation_tracking_gap']);
const externalIncompleteReasons = new Set(['external_rotation_return_not_observed',
  'external_rotation_no_completed_repetitions', 'external_rotation_fewer_than_three_repetitions',
  'external_rotation_motion_too_brief']);

/** Explain stored analysis limits without treating an inferred pose as a filming mistake. */
export function externalRotationQualityMessage(reasons: string[]): string | null {
  if (reasons.includes('external_rotation_unrepresentative_repetitions')) return '큰 동작이 제외되어 작은 동작만으로 대표 각도를 계산하지 않았어요.';
  if (reasons.includes('external_rotation_peak_not_measurable')) return '동작은 확인됐지만 최대각을 계산하지 못한 구간이 있어요.';
  if (reasons.includes('external_rotation_angle_samples_missing')) return '동작 중 일부 구간의 각도를 계산하지 못했어요.';
  if (reasons.includes('external_rotation_incomplete_larger_attempt')) return '더 큰 미완료 동작이 있어 완료 반복 평균을 연구 기준과 비교하지 않아요.';
  const coordinates = reasons.some(reason => externalCoordinateReasons.has(reason)
    || reason.endsWith('_missing_or_occluded') || ['person_missing', 'invalid_person_box', 'tracking_lost', 'multiple_people'].includes(reason));
  const posture = reasons.some(reason => externalPostureReasons.has(reason));
  if (coordinates && posture) return '팔 위치 추정이 불안정하거나 자세 조건을 확인하지 못한 구간이 있어요.';
  if (coordinates) return '팔 위치를 안정적으로 추정하지 못한 구간이 있어요.';
  if (posture) return '추정한 팔 위치가 외회전 계산의 자세 조건을 충족하지 못한 구간이 있어요.';
  if (reasons.includes('external_rotation_invalid_frame_in_attempt')) return '반복 중 각도를 계산하지 못한 구간이 있어요.';
  if (reasons.includes('external_rotation_motion_too_brief')) return '짧은 움직임은 완료 반복에서 제외했어요.';
  if (reasons.includes('external_rotation_no_completed_repetitions')) return '대표각 계산에 사용할 수 있는 완료 반복이 없어요.';
  if (reasons.some(reason => externalIncompleteReasons.has(reason))) return '각도를 계산한 완료 반복이 부족해 연구 기준과 비교하지 않아요.';
  if (reasons.includes('external_rotation_bridged_geometry_gap')) return '순간적인 자세 판정 누락을 제외하고 관찰된 동작을 연결했어요.';
  if (reasons.includes('external_rotation_setup_not_confirmed') || reasons.includes('external_rotation_camera_metadata_missing')) return '이 기록의 시작 자세 또는 카메라 정보가 없어 비교가 제한돼요.';
  if (reasons.some(reason => reason.endsWith('_outside_frame') || reason.endsWith('_near_frame_edge'))) return '각도 계산에 필요한 관절이 화면 밖이나 가장자리에 있어요.';
  if (reasons.includes('external_rotation_minor_movement')) return '주요 반복보다 작은 움직임은 별도로 기록했어요.';
  return reasons.length ? '외회전각을 계산할 수 있는 구간이 제한돼요. 분석 상세에서 이유를 확인해 주세요.' : null;
}

/** Distinct fixable causes behind the given reasons, highest priority first. */
export function captureBlockers(reasons: string[], { captureProtocol }: { captureProtocol?: string | null } = {}): CaptureBlocker[] {
  // Archived reasons never instruct users to restore a retired acquisition method.
  const comfort = captureProtocol === 'upper-body-side-comfort-v1';
  const externalRotation = captureProtocol === 'upper-body-front-external-rotation-v1';
  const frontView = externalRotation || captureProtocol === 'upper-body-front-abduction-v1';
  const relevant = reasons.filter(reason => !retainedMotionReasons.has(reason)
    && !(externalRotation && ['external_rotation_return_not_observed', 'external_rotation_fewer_than_three_repetitions', 'external_rotation_no_completed_repetitions', 'external_rotation_minor_movement'].includes(reason))
    && !(comfort && optionalComfortReasons.has(reason))
    && !isHistoricalReferenceReason(reason));
  const found = blockerRules.filter(([, matches]) => relevant.some(matches)).map(([blocker]) => {
    if (frontView && blocker.id === 'occluded') return { ...blocker, title: '팔 위치를 안정적으로 추정하지 못했어요', action: '카메라를 정면으로 마주 보고, 양쪽 어깨·팔꿈치·손목이 몸이나 옷에 가려지지 않게 해 주세요.' };
    if (externalRotation && blocker.id === 'out_of_frame') return { ...blocker, action: '한 걸음 뒤로 물러나 머리부터 골반까지, 바깥으로 돌린 손과 반대 손이 화면 안에 있게 해 주세요.' };
    return blocker;
  });
  if (externalRotation) {
    if (relevant.some(reason => externalCoordinateReasons.has(reason)) && !found.some(blocker => ['occluded', 'no_person', 'other_people'].includes(blocker.id))) found.push({ id: 'external_rotation_coordinates', title: '팔 위치 추정이 불안정한 구간이 있어요', action: '양쪽 팔꿈치와 손목이 잘 보이는지 영상을 확인해 주세요.' });
    if (relevant.some(reason => externalPostureReasons.has(reason))) found.push({ id: 'external_rotation_setup', title: '외회전 자세 조건을 확인하지 못한 구간이 있어요', action: '추정한 관절 위치로 판정한 결과예요. 팔꿈치 90°·옆구리 고정·반대 팔 내림을 영상에서 확인해 주세요.' });
    if (relevant.includes('external_rotation_peak_not_measurable')) found.unshift({ id: 'external_rotation_peak', title: '동작은 확인했지만 최대각을 계산하지 못했어요', action: '동작 완료 횟수와 각도 계산 성공 여부는 구분해 기록해요.' });
    if (relevant.includes('external_rotation_unrepresentative_repetitions')) found.unshift({ id: 'external_rotation_repetitions', title: '대표 각도를 계산하지 않았어요', action: '큰 동작이 제외되어 작은 동작만으로 평균을 내지 않았어요.' });
    if (!found.length && relevant.some(reason => reason.startsWith('external_rotation_'))) found.push({ id: 'external_rotation_analysis', title: '외회전 분석에 제한이 있어요', action: externalRotationQualityMessage(relevant)! });
  }
  return found.length || !relevant.length ? found : [genericBlocker];
}

function isHistoricalReferenceReason(reason: string): boolean {
  return reason === 'reference_mode_none' || reason.startsWith('thorax_') || reason.includes('marker');
}

export function qualityReason(reason: string) {
  if (isHistoricalReferenceReason(reason)) return '이전 측정 방식의 기준 정보가 부족해 저장 당시 계산하지 못한 지표예요.';
  if (reasons[reason]) return reasons[reason];
  for (const [suffix, description] of Object.entries(suffixes)) {
    if (reason.endsWith(suffix)) {
      const part = reason.slice(0, -suffix.length);
      const side = part.startsWith('left_') ? '왼쪽 ' : part.startsWith('right_') ? '오른쪽 ' : '';
      const name = part.replace(/^(left|right)_/, '');
      return `${side}${parts[name] || '신체 부위'}: ${description}`;
    }
  }
  return '이 구간의 분석에 제한이 있어요. 상세 분석 기록을 확인해 주세요.';
}
