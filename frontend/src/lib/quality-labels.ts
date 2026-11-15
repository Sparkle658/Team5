const reasons: Record<string, string> = {
  external_rotation_geometry_too_small: '반대 팔의 기준 길이가 너무 작아 외회전각을 계산하지 못함',
  external_rotation_projection_out_of_domain: '두 팔 길이의 투영 비율이 계산 범위를 벗어남',
  external_rotation_forearm_not_horizontal: '측정하는 아래팔이 수평을 벗어남',
  external_rotation_reference_arm_not_hanging: '기준으로 쓰는 반대 팔을 아래로 내린 자세가 확인되지 않음',
  external_rotation_upperarm_not_at_side: '위팔이 몸통 옆에서 떨어짐',
  external_rotation_shoulders_or_camera_tilted: '어깨선 또는 카메라의 기울기가 큼',
  external_rotation_front_view_not_established: '정면 촬영 조건이 충분히 확인되지 않음',
  external_rotation_tracking_gap: '외회전 중 관절 검출이 끊김',
  external_rotation_invalid_frame_in_attempt: '반복 중 자세나 관절 검출 조건을 만족하지 못한 구간이 있음',
  external_rotation_return_not_observed: '처음 자세로 돌아오는 구간이 없어 부분 동작으로 기록함',
  external_rotation_no_completed_repetitions: '유효하게 완료한 외회전 반복이 없음',
  external_rotation_fewer_than_three_repetitions: '유효한 외회전 반복이 3회 미만이어서 문헌 기준과 비교하지 않음',
  external_rotation_setup_not_confirmed: '외회전 시작 자세의 사용자 확인 기록이 없음',
  external_rotation_camera_metadata_missing: '촬영 카메라·좌우 반전 정보가 확인되지 않음',
  not_applicable: '이 동작에서 계산하지 않는 지표',
  tracking_lost: '분석 대상 추적 소실',
  multiple_people: '여러 사람이 보여 분석 대상이 불명확함',
  person_missing: '사람이 검출되지 않은 구간 있음',
  invalid_person_box: '사람 영역을 안정적으로 검출하지 못함',
  degenerate_body_axis: '몸통 기준축을 안정적으로 계산할 수 없음',
  thorax_reference_missing: '흉곽 표식 기준이 없어 상대 지표를 계산하지 않음',
  marker_baseline_missing: '처음 3초의 표식 기준 길이·위치가 확보되지 않음',
  baseline_marker_reference_missing: '처음 3초 동안 표식과 어깨가 안정적으로 보여야 상승량을 계산할 수 있음',
  baseline_marker_reference_missing_or_not_still: '표식 기준 구간이 부족하거나 움직임이 큼',
  reference_mode_none: '표식 없는 촬영으로 선택함',
  marker_pair_missing: 'ID 0과 ID 1 표식이 모두 보여야 함',
  marker_duplicate_id: '같은 ID의 표식이 여러 개 보여 기준이 불명확함',
  marker_invalid_corners: '표식 모서리를 안정적으로 읽지 못함',
  marker_outside_frame: '표식 전체가 영상 안에 들어와야 함',
  marker_degenerate_or_oblique: '표식이 너무 작거나 비스듬하고 찌그러져 보임',
  marker_pair_degenerate: '표식 간격이 너무 좁아 기준축을 계산하지 못함',
  marker_pair_reversed: 'ID 0은 위, ID 1은 아래에 있어야 함',
  marker_axis_implausible: '표식축이 촬영 안내의 위·아래 배치와 크게 다름',
  marker_pair_scale_mismatch: '두 표식이 다른 크기나 방향으로 보임',
  marker_person_reference_missing: '측정할 어깨가 보이지 않아 표식을 사람과 연결하지 못함',
  marker_person_scale_missing: '상체 관절이 부족해 표식 위치를 확인하지 못함',
  marker_separation_implausible: '상체 크기에 비해 표식 간격이 맞지 않음',
  marker_outside_selected_thorax_region: '표식이 선택한 팔 쪽 가슴·갈비뼈 영역에서 벗어남',
  marker_person_box_invalid: '사람 영역을 확인하지 못해 표식 연결을 중단함',
  marker_outside_selected_person: '표식이 검출된 사람 영역 밖에 있음',
  marker_runtime_unavailable: '서버의 표식 인식 기능을 불러오지 못함',
  marker_detection_failed: '해당 프레임의 표식을 읽지 못함',
  thorax_tracking_gap_in_repetition: '반복 중 흉곽 기준 검출이 끊겨 상대 최대각을 확정하지 못함',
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
    reason => !reason.startsWith('marker_') && (reason.endsWith('_outside_frame') || reason.endsWith('_near_frame_edge'))],
  [{ id: 'occluded', title: '측정하는 팔이 잘 보이지 않았어요', action: '측정할 팔이 카메라 쪽으로 오게 정측면으로 서고, 몸이나 옷에 팔이 가려지지 않게 해 주세요.' },
    reason => reason.endsWith('_missing_or_occluded') || ['missing_at_peak', 'missing_near_peak', 'degenerate_joint_vector'].includes(reason)],
  [{ id: 'baseline', title: '처음 정지 자세가 충분히 찍히지 않았어요', action: '녹화가 시작되면 안내받은 시작 자세에서 3초 동안 멈춰 주세요.' },
    reason => ['baseline_missing_or_not_still', 'raised_baseline_missing_or_not_still'].includes(reason)],
  [{ id: 'repetitions', title: '팔 들기 동작이 충분히 잡히지 않았어요', action: '안내 음성에 맞춰 편안한 범위에서 팔을 충분히 올렸다가 끝까지 내려 주세요.' },
    reason => ['no_valid_repetitions', 'fewer_than_three_repetitions', 'incomplete_repetition', 'repetition_range_not_reached', 'movement_shorter_than_0.5_seconds', 'lowered_position_not_reached'].includes(reason)],
  [{ id: 'markers', title: '흉곽 표식을 읽지 못했어요', action: 'ID 0·1 표식이 평평하게 붙어 있고, 팔이나 옷 주름에 가려지지 않는지 확인해 주세요.' },
    reason => reason.startsWith('marker_') || reason.startsWith('thorax_') || reason.startsWith('baseline_marker_reference_missing')],
];

const genericBlocker: CaptureBlocker = { id: 'generic', title: '분석에 쓸 수 있는 구간이 부족했어요', action: '촬영 안내대로 다시 찍어 주세요.' };

// In the comfortable-range protocol, an early stop or partial cycle is useful
// evidence. Neither should instruct a person to repeat a painful movement.
const retainedMotionReasons = new Set(['partial_motion_retained', 'recording_ended_before_return', 'return_not_observed']);
const optionalComfortReasons = new Set(['baseline_missing_or_not_still', 'raised_baseline_missing_or_not_still',
  'no_valid_repetitions', 'fewer_than_three_repetitions', 'incomplete_repetition', 'repetition_range_not_reached',
  'movement_shorter_than_0.5_seconds', 'lowered_position_not_reached']);

/** Distinct fixable causes behind the given reasons, highest priority first. */
export function captureBlockers(reasons: string[], { markerFree = false, captureProtocol }: { markerFree?: boolean; captureProtocol?: string | null } = {}): CaptureBlocker[] {
  // Without markers, thorax-relative metrics are skipped by design, not by a capture problem.
  const comfort = captureProtocol === 'upper-body-side-comfort-v1';
  const externalRotation = captureProtocol === 'upper-body-front-external-rotation-v1';
  const relevant = reasons.filter(reason => !retainedMotionReasons.has(reason)
    && !(externalRotation && ['external_rotation_return_not_observed', 'external_rotation_fewer_than_three_repetitions', 'external_rotation_no_completed_repetitions'].includes(reason))
    && !(comfort && optionalComfortReasons.has(reason))
    && !(markerFree && (reason === 'reference_mode_none' || reason.startsWith('thorax_') || reason.includes('marker'))));
  const found = blockerRules.filter(([, matches]) => relevant.some(matches)).map(([blocker]) => {
    if (externalRotation && blocker.id === 'occluded') return { ...blocker, action: '카메라를 정면으로 마주 보고, 양쪽 어깨·팔꿈치·손목이 몸이나 옷에 가려지지 않게 해 주세요.' };
    if (externalRotation && blocker.id === 'out_of_frame') return { ...blocker, action: '한 걸음 뒤로 물러나 머리부터 골반까지, 바깥으로 돌린 손과 반대 손이 화면 안에 있게 해 주세요.' };
    return blocker;
  });
  if (externalRotation && relevant.some(reason => reason.startsWith('external_rotation_'))) found.push({ id: 'external_rotation_setup', title: '외회전 촬영 자세를 확인해 주세요', action: '휴대폰을 팔꿈치 높이에 고정하고 정면을 유지해 주세요. 측정 팔꿈치는 90°로 옆구리에 붙이고 반대 팔은 아래로 내려 주세요.' });
  return found.length || !relevant.length ? found : [genericBlocker];
}

export function qualityReason(reason: string) {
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
