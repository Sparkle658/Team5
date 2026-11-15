import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { theme } from '../theme';
import type { Analysis, MotionAttempt, MotionPhase, ObservedMotion } from '../lib/types';
import { COMFORT_CAPTURE_PROTOCOL } from '../lib/capture-source';
import { qualityReason } from '../lib/quality-labels';
import { isExternalRotationAnalysis } from '../lib/measurement-display';

function describe(phase: MotionPhase | undefined): string {
  if (!phase?.valid || phase.duration_s == null || phase.mean_speed_deg_s == null) {
    return '측정 불가 · 구간 미완료 또는 검출 누락';
  }
  return `${phase.duration_s.toFixed(2)}초 · 평균 속력 ${phase.mean_speed_deg_s.toFixed(1)}°/초${phase.range_fully_traversed === false ? ' · 관찰된 일부 범위만' : ''}`;
}

/** Read stored timing; never infer pain or recompute kinematics in the app. */
export function MovementTiming({ analysis }: { analysis?: Analysis | null }) {
  const [expanded, setExpanded] = useState(false);
  const result = analysis?.status === 'completed' ? analysis.result : null;
  const dynamics = result?.dynamics;
  const text = { color: theme.text.secondary, fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20] };
  if (isExternalRotationAnalysis(analysis)) return null;
  if (result?.versions.protocol === COMFORT_CAPTURE_PROTOCOL) {
    const observed = result.observed_motion as ObservedMotion | undefined;
    const attempts = (result.attempts ?? []) as MotionAttempt[];
    return <View style={{ gap: theme.space[8], marginTop: theme.space[12] }}>
      <Text style={{ color: theme.text.primary, fontWeight: theme.fontWeight[600] }}>관찰된 움직임</Text>
      <Text style={{ ...text, color: theme.text.primary }}>
        {observed?.max_angle_deg != null
          ? `영상에서 관찰된 최대각 ${observed.max_angle_deg.toFixed(1)}°${observed.max_time_s != null ? ` · ${observed.max_time_s.toFixed(1)}초` : ''}`
          : '팔 위치 검출이 부족해 최대각을 계산하지 못했어요.'}
      </Text>
      <Text style={text}>중간에 멈춘 움직임도 포함해요. 화면 수직 기준 추정 각도이며, 최대 가동 범위나 통증 원인을 확정하는 수치는 아니에요.</Text>
      {!attempts.length && observed?.max_angle_deg != null && <Text style={text}>별도 반복으로 구분된 동작은 없지만, 관찰된 각도는 기록했어요.</Text>}
      {attempts.map(attempt => <View key={attempt.attempt_no} style={{ gap: theme.space[4] }}>
        <Text style={{ ...text, color: theme.text.primary }}>{attempt.attempt_no}번째 동작 · {attempt.status === 'completed' ? '완료' : '부분 기록'} · {attempt.start_time_s.toFixed(1)}–{attempt.end_time_s.toFixed(1)}초</Text>
        <Text style={text}>최대 {attempt.peak_angle_deg.toFixed(1)}° · {attempt.peak_time_s.toFixed(1)}초</Text>
        <Text style={text}>올리기 {describe(attempt.ascent)}</Text>
        <Text style={text}>내리기 {describe(attempt.descent)}</Text>
        {attempt.reason && <Text style={text}>{qualityReason(attempt.reason)}</Text>}
      </View>)}
    </View>;
  }
  if (!dynamics) return null;
  const raised = result?.versions.protocol === 'upper-body-side-raised-v1';
  return <View style={{ gap: theme.space[8], marginTop: theme.space[12] }}>
    <Text style={{ color: theme.text.primary, fontWeight: theme.fontWeight[600] }}>반복별 움직임 시간</Text>
    <Text style={text}>화면 수직 기준 팔 거상각으로 구간을 나눴어요. 속도가 느려졌다는 사실만으로 통증·충돌을 판정하지 않아요.</Text>
    {!dynamics.repetitions.length && <Text style={text}>완료된 반복이 없어 동작 시간을 요약할 수 없어요.</Text>}
    {dynamics.repetitions.map(rep => <View key={rep.rep_no} style={{ gap: theme.space[4] }}>
      <Text style={text}>{rep.rep_no}회 · {raised ? '내리기' : '올리기'} {describe(raised ? rep.descent : rep.ascent)}</Text>
      <Text style={text}>{raised ? '다시 올리기' : '내리기'} {describe(raised ? rep.ascent : rep.descent)}</Text>
      {expanded && <>
        <Text style={text}>상승 0–60°: {describe(rep.ascent_0_60)}</Text>
        <Text style={text}>상승 60–120°: {describe(rep.ascent_60_120)}</Text>
        <Text style={text}>하강 120–60°: {describe(rep.descent_60_120)}</Text>
        <Text style={text}>하강 60–0°: {describe(rep.descent_0_60)}</Text>
      </>}
    </View>)}
    {!!dynamics.repetitions.length && <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ ...text, color: theme.action.primary }}>{expanded ? '각도 구간별 시간 접기' : '각도 구간별 시간·속력 보기'}</Text>
    </Pressable>}
  </View>;
}
