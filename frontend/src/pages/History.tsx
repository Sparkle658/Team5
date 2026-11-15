import { theme } from '../theme';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useAuth } from '../lib/auth';
import { useForegroundPolling } from '../lib/useForegroundPolling';
import { errorMessage, getSession, listSessions, mediaUrl, patchSession, query, shareDownload, startAnalysis } from '../lib/api';
import type { Session } from '../lib/types';
import { AnalysisCards, Button, Card, Chip, ErrorText, Field, Page, VideoPreview, metricLabels, number, styles } from '../components/ui';
import { regionLabel } from '../body-chart-data';
import { armMetricKey, metricLabel, shownMetricKeys } from '../lib/measurement-display';
import { metricValue } from '../lib/session-data';
function date(iso: string) { return new Date(iso).toLocaleString('ko-KR'); }
function RecordCard({ item }: { item: Session }) { return <Pressable accessibilityRole="button" onPress={() => router.push(`/records/${item.id}`)}>
<Card>
<Text style={styles.heading}>{date(item.captured_at)}</Text>
<Text style={styles.text}>{item.movement_id === 'shoulder_external_rotation' ? '팔 바깥으로 돌리기' : item.movement_id === 'shoulder_abduction' ? '팔 옆으로 들기' : '팔 앞으로 들기'} · {item.setup.side === 'left' ? '왼팔' : '오른팔'}</Text>
<Text style={styles.muted}>{metricLabel(armMetricKey(item), item.analysis)} {number(metricValue(item, armMetricKey(item)))} · 동작 중 어깨 통증 {item.symptoms.pain_during ?? '미입력'}</Text>
<Text style={{ color: theme.action.primary }}>{item.analysis?.status === 'completed' ? '결과 보기' : item.analysis?.status === 'failed' ? '분석 실패 · 증상 기록 보기' : item.analysis ? '분석 진행 상태 보기' : '증상 기록 보기'} →</Text>
</Card>
</Pressable>; }
function Trends({ items }: { items: Session[] }) {
  const [selectedMetric, setMetric] = useState(''); const [width, setWidth] = useState(0);
  const reference = items.find(item => item.analysis?.status === 'completed');
  const availableKeys = [...shownMetricKeys(Object.keys(metricLabels), reference?.analysis), 'pain'];
  const metric = availableKeys.includes(selectedMetric) ? selectedMetric : armMetricKey(reference);
  const comparable = reference ? items.filter(item => item.comparison_key === reference.comparison_key).slice().reverse() : [];
  const points = comparable.map(item => ({ item, value: metric === 'pain' ? item.symptoms.pain_during : item.analysis?.result?.metrics[metric]?.value ?? null }));
  const finite = points.flatMap(p => p.value === null ? [] : [p.value]);
  const min = metric === 'pain' ? 0 : finite.length ? Math.floor(Math.min(...finite) / 10) * 10 - 5 : 0;
  const max = metric === 'pain' ? 10 : finite.length ? Math.ceil(Math.max(...finite) / 10) * 10 + 5 : 180;
  const timestamps = points.map(point => new Date(point.item.captured_at).getTime());
  const startTime = timestamps[0] ?? 0;
  const endTime = timestamps[timestamps.length - 1] ?? startTime;
  const x = (i: number) => endTime === startTime
    ? 35 + Math.max(0, width - 55) / 2
    : 35 + ((timestamps[i] - startTime) / (endTime - startTime)) * Math.max(0, width - 55);
  const y = (value: number) => 145 - ((value - min) / (max - min || 1)) * 120;
  const segments: string[][] = [[]]; points.forEach((point, i) => { if (point.value === null) segments.push([]); else segments[segments.length - 1].push(`${x(i)},${y(point.value)}`); });
  return <Card title="같은 조건의 기록 추이">
<View style={styles.row}>{Object.entries({ ...metricLabels, pain: '동작 중 통증' }).filter(([key]) => availableKeys.includes(key)).map(([key, label]) => <Chip key={key} label={label} active={metric === key} onPress={() => setMetric(key)} />)}</View>
    {!points.length ? <Text style={styles.muted}>분석이 완료된 기록이 쌓이면 추이를 표시해요.</Text> : <>
<View onLayout={e => setWidth(e.nativeEvent.layout.width)}>{width > 0 && <Svg width={width} height={165}>
<Line x1={35} y1={145} x2={width - 10} y2={145} stroke={theme.border.divider} />{segments.filter(segment => segment.length > 1).map((segment, i) => <Polyline key={i} points={segment.join(' ')} fill="none" stroke={theme.data.trend.legacy} strokeWidth={2.5} />)}{points.map((point, i) => point.value === null ? null : <Circle key={point.item.id} cx={x(i)} cy={y(point.value)} r={4} fill={theme.data.trend.legacy} />)}</Svg>}</View>
<View style={[styles.row, { justifyContent: 'space-between' }]}>
<Text style={styles.muted}>{new Date(points[0].item.captured_at).toLocaleDateString('ko-KR')}</Text>
<Text style={styles.muted}>{new Date(points[points.length - 1].item.captured_at).toLocaleDateString('ko-KR')}</Text>
</View>
<Text style={styles.muted}>{metric === 'pain' ? '통증 점수' : '각도'} 범위: {min.toFixed(0)}~{max.toFixed(0)}{metric === 'pain' ? '점' : '°'} · 최근 같은 조건 {points.length}개 · 가로축은 실제 촬영 시각</Text>
</>}
    <Text style={styles.muted}>참여자·동작·측정 측·촬영 조건·분석 버전이 같은 기록만 연결해요. 측정 불가 구간은 선을 끊고, 통증은 사용자 보고값으로 표시해요.</Text>{reference && comparable.length < items.length && <Text style={styles.muted}>다른 조건이거나 분석 전인 기록 {items.length - comparable.length}개는 이 비교에서 제외했어요.</Text>}
  </Card>;
}
function useRecords() {
  const { scopeKey } = useAuth(); const [items, setItems] = useState<Session[]>([]); const [total, setTotal] = useState(0); const [error, setError] = useState(''); const [loading, setLoading] = useState(false); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [offset, setOffset] = useState(0); const sequence = useRef(0);
  const load = useCallback(async (canApply: () => boolean = () => true) => {
    const id = ++sequence.current;
    setLoading(true);
    try {
      const data = await listSessions({
        date_from: from,
        date_to: to,
        limit: 50,
        offset,
      });
      if (id === sequence.current && canApply()) {
        setItems(data.items);
        setTotal(data.total);
        setError('');
      }
    } catch (e) {
      if (id === sequence.current && canApply()) setError(errorMessage(e));
    } finally {
      if (id === sequence.current && canApply()) setLoading(false);
    }
  }, [from, to, offset]);
  useForegroundPolling(load, 10000, true, JSON.stringify([scopeKey, from, to, offset]));

  return { items, total, error, setError, loading, load, from, to, setFrom, setTo, offset, setOffset };
}
export function Dashboard() {
  const r = useRecords();
  return <Page title="오늘의 움직임" subtitle="어깨 움직임과 목·몸통의 변화를 함께 기록해요.">
<Card>
<Text style={styles.heading}>저장된 기록 {r.total}개</Text>
<Button title="새 기록 시작" onPress={() => router.push('/record')} />
</Card>
<ErrorText message={r.error} />{r.loading && !r.items.length && <ActivityIndicator color={theme.action.primary} />}<Trends items={r.items} />
<Text style={styles.heading}>최근 기록</Text>{!r.items.length && !r.loading && <Card>
<Text style={styles.muted}>저장된 기록이 없어요. 첫 기록을 시작해 보세요.</Text>
</Card>}{r.items.slice(0, 3).map(item => <RecordCard key={item.id} item={item} />)}<Button title="모든 기록 보기" secondary onPress={() => router.push('/records')} />
</Page>;
}
export function Records() {
  const r = useRecords(); const [exporting, setExporting] = useState(false);
  const download = async (format: 'pdf' | 'csv') => { setExporting(true); try { await shareDownload(`/reports?${query({ date_from: r.from, date_to: r.to, format })}`, format); } catch (e) { r.setError(errorMessage(e)); } finally { setExporting(false); } };
  return <Page title="내 기록" subtitle="영상 분석 결과와 증상 기록을 확인해요.">
<Card title="조회 조건">
<Field label="시작 날짜 (YYYY-MM-DD, 선택)" value={r.from} onChangeText={v => { r.setOffset(0); r.setFrom(v); }} placeholder="YYYY-MM-DD" />
<Field label="마지막 날짜 (YYYY-MM-DD, 선택)" value={r.to} onChangeText={v => { r.setOffset(0); r.setTo(v); }} placeholder="YYYY-MM-DD" />
<Button title="새로고침" secondary onPress={() => void r.load()} busy={r.loading} />
<Button title="PDF 보고서 저장·공유" secondary onPress={() => void download('pdf')} busy={exporting} />
<Button title="CSV 기록 저장·공유" secondary onPress={() => void download('csv')} busy={exporting} />
</Card>
<ErrorText message={r.error} />
<Text style={styles.text}>총 {r.total}개 · {r.items.length ? r.offset + 1 : 0}~{r.offset + r.items.length}</Text>{!r.items.length && !r.loading && <Card>
<Text style={styles.muted}>이 조건에 해당하는 기록이 없어요.</Text>
</Card>}{r.items.map(item => <RecordCard key={item.id} item={item} />)}{r.offset > 0 && <Button title="이전 50개" secondary onPress={() => r.setOffset(Math.max(0, r.offset - 50))} />}{r.offset + r.items.length < r.total && <Button title="다음 50개" secondary onPress={() => r.setOffset(r.offset + 50)} />}</Page>;
}
export function Detail() {
  const { id } = useLocalSearchParams<{ id: string }>(); const [item, setItem] = useState<Session | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [previous, setPrevious] = useState<Session | null>(null); const pendingAnalysis = useRef<{ id?: string; requestId: string } | null>(null);
  const load = useCallback(async (canApply: () => boolean = () => true) => {
    try {
      const result = await getSession(id);
      if (!canApply()) return;
      setItem(result);
      setError('');
      const records = await listSessions({ limit: 200 });
      if (!canApply()) return;
      setPrevious(records.items.find(s => s.id !== result.id
        && s.captured_at < result.captured_at
        && s.comparison_key === result.comparison_key
        && s.analysis?.status === 'completed') || null);
    } catch (e) {
      if (canApply()) setError(errorMessage(e));
    }
  }, [id]);
  useForegroundPolling(load, 5000, true, id);

  const reanalyze = async () => { if (!item?.video_id || busy) return; setBusy(true); try { pendingAnalysis.current ||= { requestId: Crypto.randomUUID() }; const analysisId = pendingAnalysis.current.id || (await startAnalysis(item.video_id, item.setup, pendingAnalysis.current.requestId)).id; pendingAnalysis.current.id = analysisId; setItem(await patchSession(item.id, analysisId)); pendingAnalysis.current = null; } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } };
  const downloadFrames = async () => { if (!item?.analysis_id) return; setBusy(true); try { await shareDownload(`/analyses/${item.analysis_id}/frames.csv`, 'csv'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } };
  return <Page title="기록 상세" subtitle={item ? date(item.captured_at) : '기록을 불러오는 중이에요.'}>
<Button title="기록 목록으로" secondary onPress={() => router.replace('/records')} />
<ErrorText message={error} />{!item ? <ActivityIndicator color={theme.action.primary} /> : <>
    <Card title="촬영 정보">
<Text style={styles.text}>내 기록 · 팔 앞으로 들기 · {item.setup.side === 'left' ? '왼팔' : '오른팔'}</Text>
<Text style={styles.muted}>화면 {item.setup.facing_direction === 'left' ? '왼쪽' : '오른쪽'}을 바라봄 · 렌즈 높이 {item.setup.lens_height_cm ?? '미입력'}cm · 거리 {item.setup.distance_cm ?? '미입력'}cm{ '\n' }고정 {item.setup.tripod_used ? '확인' : '미확인'} · 측면 {item.setup.side_view_confirmed ? '확인' : '미확인'} · 수평 {item.setup.level_confirmed ? '확인' : '미확인'}</Text>{item.video && <>
<VideoPreview key={item.video.id} uri={mediaUrl(item.video.playback_url)} />
<Text style={styles.muted}>{item.video.original_filename} · {item.video.duration_seconds.toFixed(1)}초</Text>
</>}</Card>
    <AnalysisCards analysis={item.analysis} />
    <Card title="이전 기록과 비교">{previous ? <>
<Text style={styles.muted}>{date(previous.captured_at)} · 같은 촬영 조건·버전</Text>{Object.entries(metricLabels).map(([key, label]) => { const before = previous.analysis?.result?.metrics[key]?.value; const after = item.analysis?.result?.metrics[key]?.value; return <Text key={key} style={styles.text}>{label}: {number(before)} → {number(after)}{before != null && after != null ? ` (차이 ${(after - before).toFixed(1)}°)` : ''}</Text>; })}<Text style={styles.muted}>관찰된 수치 차이예요. 아직 반복측정 오차와 치료 효과를 판정할 수 없어요.</Text>
</> : <Text style={styles.muted}>같은 참여자·동작·측정 측·촬영 조건·버전으로 비교할 이전 분석 기록이 없어요.</Text>}</Card>
    <Card title="증상 기록">
<Text style={styles.text}>촬영 전 어깨 통증: {item.symptoms.pain_before ?? '미입력'}{ '\n' }동작 중 어깨 통증: {item.symptoms.pain_during ?? '미입력'}{ '\n' }통증 부위: {item.symptoms.pain_regions.map(regionLabel).join(', ') || '선택 없음'}</Text>{Object.entries(item.symptoms.group_pain).map(([key, value]) => <Text key={key} style={styles.text}>{({ neck: '목', shoulder: '어깨', back: '등' } as Record<string, string>)[key] || key}: {value ?? '미입력'}</Text>)}<Text style={styles.text}>목 통증: {item.symptoms.neck_pain === null ? '미입력' : item.symptoms.neck_pain ? '있음' : '없음'} · 팔 저림: {item.symptoms.arm_tingling === null ? '미입력' : item.symptoms.arm_tingling ? '있음' : '없음'}{ '\n' }상황: {item.symptoms.situations.join(', ') || '입력 없음'}{ '\n' }관리: {item.symptoms.treatments.join(', ') || '입력 없음'}{ '\n' }운동: {item.symptoms.exercise || '입력 없음'}{ '\n' }메모: {item.symptoms.notes || '입력 없음'}</Text>
</Card>
    {item.video_id && <Button title={pendingAnalysis.current ? '재분석 연결 다시 시도' : '같은 영상 재분석'} onPress={() => void reanalyze()} busy={busy} disabled={!!item.analysis && ['queued', 'processing'].includes(item.analysis.status)} />}
    {item.analysis?.status === 'completed' && <Button title="프레임별 CSV 저장·공유" secondary onPress={() => void downloadFrames()} busy={busy} />}
    <Card title="분석 이력">
<Text style={styles.muted}>{item.analysis_history?.length ? item.analysis_history.map(a => `${a.id.slice(0, 8)} · ${a.status}`).join('\n') : '분석 이력이 없어요.'}</Text>{item.analysis?.result?.versions && <Text style={styles.muted}>{Object.entries(item.analysis.result.versions).map(([key, value]) => `${key}: ${value}`).join('\n')}</Text>}</Card>
  </>}</Page>;
}
