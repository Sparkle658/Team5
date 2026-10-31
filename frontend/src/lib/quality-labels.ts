const reasons: Record<string, string> = {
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
  incomplete_repetition: '팔을 내리는 동작이 완료되지 않음',
  repetition_range_not_reached: '반복 판정 범위에 도달하지 않음',
};
const parts: Record<string, string> = {
  ear: '귀', shoulder: '어깨', elbow: '팔꿈치', hip: '골반', wrist: '손목',
};
const suffixes: Record<string, string> = {
  _missing_or_occluded: '가려졌거나 검출되지 않음',
  _outside_frame: '영상 밖에 있음',
  _near_frame_edge: '영상 가장자리에 가까움',
};
export function qualityReason(reason: string) {
  if (reasons[reason]) return reasons[reason];
  for (const [suffix, description] of Object.entries(suffixes)) {
    if (reason.endsWith(suffix)) {
      const part = reason.slice(0, -suffix.length);
      return `${parts[part] || '신체 부위'}: ${description}`;
    }
  }
  return '이 구간의 분석에 제한이 있어요. 상세 분석 기록을 확인해 주세요.';
}
