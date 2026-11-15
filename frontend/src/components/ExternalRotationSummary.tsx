import { Text, View } from 'react-native';
import { theme } from '../theme';
import { formatMetric, isExternalRotationAnalysis } from '../lib/measurement-display';
import { qualityReason } from '../lib/quality-labels';
import type { Analysis } from '../lib/types';

/** Show the server's completed cycles and research comparison without deriving a diagnosis. */
export function ExternalRotationSummary({ analysis }: { analysis?: Analysis | null }) {
  if (analysis?.status !== 'completed' || !isExternalRotationAnalysis(analysis)) return null;
  const result = analysis.result!;
  const attempts = result.attempts ?? [];
  const reference = result.research_reference;
  const completed = attempts.filter(attempt => attempt.status === 'completed').length;
  const partial = attempts.filter(attempt => attempt.status === 'partial').length;
  const excluded = attempts.filter(attempt => attempt.status === 'excluded').length;
  const text = { color: theme.text.secondary, fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20] };
  return <View style={{ gap: theme.space[8], marginTop: theme.space[12] }}>
    <Text style={{ color: theme.text.primary, fontWeight: theme.fontWeight[600] }}>외회전 수집 결과</Text>
    <Text style={text}>유효 완료 {completed}회 · 부분 기록 {partial}회 · 제외 {excluded}회</Text>
    <Text style={text}>영상에서 관찰한 최대각 {formatMetric(result.observed_motion?.max_angle_deg)} · 부분 동작을 포함한 관찰값이며 완료 반복 평균과 구분해요.</Text>
    <Text style={text}>대표값은 유효하게 완료한 반복의 최대각 평균이에요. 정면 영상에서 반대 팔의 길이를 기준으로 계산한 2D 추정각이에요.</Text>
    {attempts.map(attempt => <View key={attempt.attempt_no} style={{ gap: theme.space[4] }}>
      <Text style={text}>{attempt.attempt_no}번째 · {attempt.status === 'completed' ? '완료' : attempt.status === 'excluded' ? '제외' : '부분 기록'} · {attempt.start_time_s.toFixed(1)}–{attempt.end_time_s.toFixed(1)}초 · 최대 {formatMetric(attempt.peak_angle_deg)}</Text>
      {attempt.reason && <Text style={text}>{qualityReason(attempt.reason)}</Text>}
    </View>)}
    {reference && <View style={{ gap: theme.space[4], padding: theme.space[12], backgroundColor: theme.surface.muted, borderRadius: theme.radius[12] }}>
      <Text style={{ ...text, color: theme.text.primary, fontWeight: theme.fontWeight[600] }}>오십견 연구 참고 기준 {reference.threshold_deg.toFixed(1)}° · 스마트폰 검증 전</Text>
      <Text style={text}>{reference.threshold_comparison === 'below' ? '완료 반복 평균이 문헌 후보 기준보다 작아요.' : reference.threshold_comparison === 'at_or_above' ? '완료 반복 평균이 문헌 후보 기준 이상이에요.' : '이 기록에서는 문헌 후보 기준과 비교하지 않아요. 유효 반복 3회와 촬영 조건을 확인해 주세요.'}</Text>
      <Text style={text}>오십견군과 건강군을 비교한 Kinect 연구의 기준이에요. 스마트폰 영상의 진단 정확도는 아직 검증하지 않았어요.</Text>
      <Text selectable style={text}>DOI: {reference.doi}</Text>
    </View>}
  </View>;
}
