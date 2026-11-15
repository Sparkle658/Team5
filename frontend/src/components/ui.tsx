import { theme } from '../theme';
import { useEffect, useMemo, type PropsWithChildren } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { Analysis } from '../lib/types';
import { qualityReason } from '../lib/quality-labels';
import { formatMetric, isExternalRotationAnalysis, metricLabel, metricNames, shownMetricKeys } from '../lib/measurement-display';
import { ExternalRotationSummary } from './ExternalRotationSummary';
import { authenticatedMediaSource } from '../lib/api';
export const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[10], alignItems: 'center' }, text: { color: theme.text.primary, fontSize: theme.fontSize[15], lineHeight: theme.lineHeight[23] }, muted: { color: theme.text.secondary, fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20] }, heading: { fontSize: theme.fontSize[19], fontWeight: theme.fontWeight[700], color: theme.text.primary }, label: { fontWeight: theme.fontWeight[600], color: theme.text.primary, marginBottom: theme.space[6], fontSize: theme.fontSize[14] }, input: { borderWidth: 1, borderColor: theme.border.control, borderRadius: theme.radius[12], backgroundColor: theme.surface.card, padding: theme.space[12], fontSize: theme.fontSize[15], color: theme.text.primary, minHeight: 48 }, card: { padding: theme.space[18], backgroundColor: theme.surface.card, borderRadius: theme.radius[20], borderWidth: 1, borderColor: theme.border.divider, gap: theme.space[12] }, error: { color: theme.feedback.error.color, lineHeight: theme.lineHeight[22], fontSize: theme.fontSize[14] }, pill: { borderRadius: theme.radius[20], paddingVertical: theme.space[9], paddingHorizontal: theme.space[14], borderWidth: 1, borderColor: theme.border.control }, activePill: { backgroundColor: theme.action.soft, borderColor: theme.action.primary } });
export function Page({ title, subtitle, children }: PropsWithChildren<{ title: string; subtitle?: string }>) { return <SafeAreaView style={{ flex: 1, backgroundColor: theme.surface.page }} edges={['top', 'right', 'bottom', 'left']}>
<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: theme.space[20], gap: theme.space[18], paddingBottom: theme.space[40] }}>
<View style={{ gap: theme.space[6] }}>
<Text style={{ color: theme.action.primary, fontWeight: theme.fontWeight[700] }}>나의 움직임 기록</Text>
<Text style={{ fontSize: theme.fontSize[27], fontWeight: theme.fontWeight[700], color: theme.text.primary }}>{title}</Text>{subtitle && <Text style={styles.muted}>{subtitle}</Text>}</View>{children}</ScrollView>
</KeyboardAvoidingView>
</SafeAreaView>; }
export function Card({ children, title }: PropsWithChildren<{ title?: string }>) { return <View style={styles.card}>{title && <Text style={styles.heading}>{title}</Text>}{children}</View>; }
export function Button({ title, onPress, disabled = false, secondary = false, busy = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean; busy?: boolean }) { return <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onPress} style={{ minHeight: 48, padding: theme.space[14], borderRadius: theme.radius[14], borderWidth: 1, borderColor: secondary ? theme.border.control : theme.action.primary, backgroundColor: secondary ? theme.action.soft : theme.action.primary, opacity: disabled || busy ? 0.45 : 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: theme.space[8] }}>{busy && <ActivityIndicator color={secondary ? theme.action.primary : theme.action.onPrimary} />}<Text style={{ color: secondary ? theme.action.onSoft : theme.action.onPrimary, fontSize: theme.fontSize[15], fontWeight: theme.fontWeight[700], textAlign: 'center' }}>{title}</Text>
</Pressable>; }
export function Field({ label, ...props }: TextInputProps & { label: string }) { return <View>
<Text style={styles.label}>{label}</Text>
<TextInput accessibilityLabel={label} placeholderTextColor={theme.text.secondary} {...props} style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }, props.style]} />
</View>; }
export function Chip({ label, active, onPress, disabled }: { label: string; active: boolean; onPress: () => void; disabled?: boolean }) { return <Pressable disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.pill, active && styles.activePill, disabled && { opacity: 0.5 }]}>
<Text style={{ color: active ? theme.action.primary : theme.text.secondary, fontWeight: theme.fontWeight[600] }}>{label}</Text>
</Pressable>; }
export function CheckRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) { return <Pressable disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={{ flexDirection: 'row', gap: theme.space[10], alignItems: 'flex-start', paddingVertical: theme.space[7] }}>
<Text style={{ color: theme.action.primary, fontSize: theme.fontSize[19] }}>{value ? '☑' : '□'}</Text>
<Text style={[styles.text, { flex: 1 }]}>{label}</Text>
</Pressable>; }
export function ErrorText({ message }: { message: string }) { return message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null; }
export function VideoPreview({ uri, onDuration, onError }: { uri: string; onDuration?: (duration: number) => void; onError?: (error: string) => void }) {
  const source = useMemo(() => ({ ...authenticatedMediaSource(uri), useCaching: false }), [uri]);
  const player = useVideoPlayer(source, p => { p.loop = false; });
  useEffect(() => { const loaded = player.addListener('sourceLoad', e => onDuration?.(e.duration)); const failed = player.addListener('statusChange', e => { if (e.status === 'error') onError?.(e.error?.message || '이 영상을 재생할 수 없어요.'); }); if (player.duration > 0) onDuration?.(player.duration); if (player.status === 'error') onError?.('이 영상을 재생할 수 없어요. 다른 영상을 선택해 주세요.'); return () => { loaded.remove(); failed.remove(); }; }, [player, onDuration, onError]);
  return <VideoView player={player} style={{ width: '100%', height: 300, backgroundColor: theme.camera.background, borderRadius: theme.radius[16] }} contentFit="contain" nativeControls />;
}
export const metricLabels = metricNames;
export const number = (n: number | null | undefined, digits = 1) => n === null || n === undefined || !Number.isFinite(n) ? '측정 불가' : `${n.toFixed(digits)}°`;
export function AnalysisCards({ analysis }: { analysis: Analysis | null }) {
  if (!analysis) return <Card>
<Text style={styles.muted}>분석 전이에요. 증상만 저장할 수도 있어요.</Text>
</Card>;
  if (analysis.status === 'failed') return <Card title="분석하지 못했어요">
<ErrorText message={analysis.error || '영상을 다시 확인해 주세요.'} />
<Text style={styles.muted}>계산하지 못한 값은 비워 두고 증상과 메모를 저장할 수 있어요.</Text>
</Card>;
  if (analysis.status !== 'completed') return <Card title={analysis.status === 'queued' ? '분석 대기 중' : '움직임 분석 중'}>
<ActivityIndicator color={theme.action.primary} />
<Text style={styles.muted}>맥의 분석 작업자가 영상을 처리해요. 화면을 떠나도 작업은 유지돼요.</Text>
</Card>;
  return <>
<Text style={styles.muted}>영상에 투영된 2차원 지표예요. 통증의 원인이나 치료 효과를 판정하지 않아요.</Text>{Object.entries(analysis.result?.metrics || {}).filter(([key]) => shownMetricKeys([key], analysis).length).map(([key, metric]) => <Card key={key} title={metricLabel(key, analysis)}>
<Text style={{ fontSize: theme.fontSize[28], fontWeight: theme.fontWeight[700], color: metric.value == null || !Number.isFinite(metric.value) ? theme.text.secondary : theme.action.primary }}>{formatMetric(metric.value, metric.unit)}</Text>
<Text style={styles.text}>{metric.quality.status === 'available' ? '분석 가능' : metric.quality.status === 'caution' ? '해석 시 주의' : '측정 불가'} · 오차 검증 전</Text>
<Text style={styles.muted}>유효 분석 구간 {(100 * metric.quality.valid_duration_ratio).toFixed(0)}% · 유효 반복 {metric.quality.valid_rep_count}회{ '\n' }가장 긴 누락 {metric.quality.longest_missing_seconds.toFixed(2)}초{ '\n' }기준 자세 {formatMetric(metric.baseline, metric.unit)} · 기준 대비 변화 {formatMetric(metric.change, metric.unit)}</Text>{metric.quality.reasons.map((reason, i) => <Text key={i} style={styles.muted}>· {qualityReason(reason)}</Text>)}</Card>)}<ExternalRotationSummary analysis={analysis} />{!isExternalRotationAnalysis(analysis) && <Text style={styles.muted}>흉곽 표식축은 옷·피부 표면의 기준이에요. 몸통·표식축 기울기는 척추 굽음각이 아니며, 머리 지표는 경추 각도·CVA가 아니에요.</Text>}
</>;
}
