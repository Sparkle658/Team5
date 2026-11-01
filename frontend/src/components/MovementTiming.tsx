import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { theme } from '../theme';
import type { Analysis, MotionPhase } from '../lib/types';

function describe(phase: MotionPhase | undefined): string {
  if (!phase?.valid || phase.duration_s == null || phase.mean_speed_deg_s == null) {
    return '측정 불가 · 구간 미완료 또는 검출 누락';
  }
  return `${phase.duration_s.toFixed(2)}초 · 평균 속력 ${phase.mean_speed_deg_s.toFixed(1)}°/초${phase.range_fully_traversed === false ? ' · 관찰된 일부 범위만' : ''}`;
}

/** Read stored timing; never infer pain or recompute kinematics in the app. */
export function MovementTiming({ analysis }: { analysis?: Analysis | null }) {
  const [expanded, setExpanded] = useState(false);
  const dynamics = analysis?.status === 'completed' ? analysis.result?.dynamics : null;
  if (!dynamics) return null;
  const text = { color: theme.text.secondary, fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20] };
  return <View style={{ gap: theme.space[8], marginTop: theme.space[12] }}>
    <Text style={{ color: theme.text.primary, fontWeight: theme.fontWeight[600] }}>반복별 움직임 시간</Text>
    <Text style={text}>화면 수직 기준 팔 거상각으로 구간을 나눴어요. 속도가 느려졌다는 사실만으로 통증·충돌을 판정하지 않아요.</Text>
    {!dynamics.repetitions.length && <Text style={text}>완료된 반복이 없어 동작 시간을 요약할 수 없어요.</Text>}
    {dynamics.repetitions.map(rep => <View key={rep.rep_no} style={{ gap: theme.space[4] }}>
      <Text style={text}>{rep.rep_no}회 · 올리기 {describe(rep.ascent)}</Text>
      <Text style={text}>내리기 {describe(rep.descent)}</Text>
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
