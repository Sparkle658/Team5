import { Text, View } from 'react-native';
import { theme } from '../theme';
import { externalRotationAttemptPeak, formatMetric, isExternalRotationAnalysis } from '../lib/measurement-display';
import { externalRotationQualityMessage, qualityReason } from '../lib/quality-labels';
import type { Analysis } from '../lib/types';

/** Show the server's completed cycles and measured angles. */
export function ExternalRotationSummary({ analysis }: { analysis?: Analysis | null }) {
  if (analysis?.status !== 'completed' || !isExternalRotationAnalysis(analysis)) return null;
  const result = analysis.result!;
  const attempts = result.attempts ?? [];
  const completed = attempts.filter(attempt => attempt.status === 'completed').length;
  const partial = attempts.filter(attempt => attempt.status === 'partial').length;
  const excluded = attempts.filter(attempt => attempt.status === 'excluded').length;
  const metric = result.metrics.external_rotation_deg;
  const supportedPeaks = result.versions.metric === 'external-rotation-2d-v4';
  const representativeNote = metric?.value == null
    ? externalRotationQualityMessage(metric?.quality.reasons ?? []) ?? '대표 각도를 계산할 수 있는 완료 반복이 없어요.'
    : supportedPeaks ? '대표각은 완료 동작의 관측 최대각 평균이에요.' : '대표각은 각도를 계산한 완료 동작의 최대각 평균이에요.';
  const text = { color: theme.text.secondary, fontSize: theme.ui.captionSize, lineHeight: theme.lineHeight[22] };
  return <View style={{ gap: theme.space[8], marginTop: theme.space[12] }}>
    <Text style={{ color: theme.text.primary, fontWeight: theme.fontWeight[600] }}>외회전 분석 결과</Text>
    <Text style={text}>동작 완료 {completed}회 · 부분 기록 {partial}회 · 제외 {excluded}회</Text>
    <Text style={text}>관찰 최대각 {formatMetric(result.observed_motion?.max_angle_deg)} · 미완료·제외 동작을 포함하며 대표각과 구분해요.</Text>
    <Text style={text}>{representativeNote} 반대 팔 길이를 기준으로 계산한 2D 추정각이에요.</Text>
    {attempts.map(attempt => <View key={attempt.attempt_no} style={{ gap: theme.space[4] }}>
      <Text style={text}>{attempt.attempt_no}번째 · {attempt.status === 'completed' ? '동작 완료' : attempt.status === 'excluded' ? '제외' : '부분 기록'} · {attempt.start_time_s.toFixed(1)}–{attempt.end_time_s.toFixed(1)}초 · {supportedPeaks ? '관측 최대각' : '최대'} {formatMetric(externalRotationAttemptPeak(attempt))}</Text>
      {attempt.reason && <Text style={text}>{qualityReason(attempt.reason)}</Text>}
    </View>)}
  </View>;
}
