import { theme } from '../theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as Crypto from 'expo-crypto';
import Slider from '@react-native-community/slider';
import BodyChart from '../body-chart';
import { GROUP_LABELS, regionLabel, selectedGroups } from '../body-chart-data';
import CameraRecorder, { type RecordingTimes } from '../components/CameraRecorder';
import { FramingGuide } from '../components/FramingGuide';
import { CaptureInstructions } from '../components/CaptureInstructions';
import { AnalysisCards, Button, Card, CheckRow, Chip, ErrorText, Field, Page, VideoPreview, styles } from '../components/ui';
import { useDraft } from '../lib/draft';
import { ApiError, errorMessage, getAnalysis, getMovements, saveSession, startAnalysis, uploadVideo } from '../lib/api';
import { preserveVideo } from '../lib/video-file';
import { useForegroundPolling } from '../lib/useForegroundPolling';
import { canEditRejectedSubmission, snapshotSubmission } from '../lib/recording-helpers';
import type { MovementId, Movements, SessionInput, Setup, Symptoms } from '../lib/types';
import { isExternalRotation, isFrontView } from '../lib/capture-protocol';
import { setupForCamera, setupForLibrary } from '../lib/capture-source';

const toggle = (list: string[], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];
function PainField({ label, value, onChange }: { label: string; value: number | null; onChange: (n: number | null) => void }) { return <View style={{ gap: theme.space[8] }}>
<Text style={styles.label}>{label}: {value === null ? '미입력' : `${value} / 10`}</Text>
<View style={styles.row}>
<Chip label="입력하기" active={value !== null} onPress={() => onChange(value ?? 0)} />
<Chip label="미입력" active={value === null} onPress={() => onChange(null)} />
</View>{value !== null && <>
<Slider accessibilityLabel={label} minimumValue={0} maximumValue={10} step={1} value={value} onValueChange={onChange} minimumTrackTintColor={theme.data.pain.control} thumbTintColor={theme.data.pain.control} />
<Text style={styles.muted}>0 통증 없음 · 10 극심한 통증</Text>
</>}</View>; }
export default function Record() {
  const { draft, ready, storageError, update, persist, reset } = useDraft();
  const [movements, setMovements] = useState<Movements | null>(null); const [camera, setCamera] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [progress, setProgress] = useState<number | null>(null); const [bodyWidth, setBodyWidth] = useState(0); const [previewError, setPreviewError] = useState('');
  const busyRef = useRef(false); const latest = useRef(draft); latest.current = draft;
  useEffect(() => { getMovements().then(setMovements).catch(e => setError(errorMessage(e))); }, []);
  useForegroundPolling(async canApply => {
    const analysisId = latest.current.analysis?.id;
    if (!analysisId) return;
    try {
      const analysis = await getAnalysis(analysisId);
      if (canApply() && latest.current.analysis?.id === analysisId) update({ analysis });
    } catch (e) {
      if (canApply()) setError(errorMessage(e));
    }
  }, 2500, !!draft.analysis && ['queued', 'processing'].includes(draft.analysis.status), draft.analysis?.id || '');

  const perform = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setProgress(null);
    }
  };
  const setup = (change: Partial<Setup>) => update({ setup: { ...draft.setup, ...change } });
  const symptoms = (change: Partial<Symptoms>) => update({ symptoms: { ...draft.symptoms, ...change } });
  const selected = async (asset: { uri: string; name: string; size?: number; mimeType?: string }, captureSetup: Setup) => { const localVideo = await preserveVideo(asset, movements?.limits.max_bytes); await persist({ setup: captureSetup, localVideo, video: null, analysis: null, analysisRequestId: Crypto.randomUUID(), capturedAt: localVideo.capturedAt, step: 2 }); setPreviewError(''); };
  const pick = () => void perform(async () => { const result = await DocumentPicker.getDocumentAsync({ type: 'video/*', multiple: false, copyToCacheDirectory: true }); if (!result.canceled) await selected(result.assets[0], setupForLibrary(draft.setup)); });
  const recorded = (uri: string, interrupted = false, timing?: RecordingTimes) => {
    setCamera(false);
    void perform(async () => {
      await selected({
        uri,
        name: `촬영-${new Date().toISOString().replace(/[:.]/g, '-')}.${uri.toLowerCase().endsWith('.mov') ? 'mov' : 'mp4'}`,
      }, { ...setupForCamera(draft.setup), ...timing?.device, side_view_confirmed: !!timing?.side_view_confirmed,
        ...(isExternalRotation(draft.setup.movement_id) ? { external_rotation_setup_confirmed: !!timing?.external_rotation_setup_confirmed } : {}) });
      if (interrupted) setError('앱이 중단되어 촬영을 종료했어요. 저장된 영상을 확인한 뒤 사용하거나 다시 촬영해 주세요.');
    });
  };
  const onDuration = useCallback((duration: number) => { const d = latest.current; if (d.localVideo && d.localVideo.duration !== duration && Number.isFinite(duration)) update({ localVideo: { ...d.localVideo, duration } }); }, []);
  const onPreviewError = useCallback((message: string) => setPreviewError(message), []);
  const upload = () => void perform(async () => {
    if (!draft.localVideo) throw new Error('먼저 영상을 촬영하거나 선택해 주세요.');
    if (draft.localVideo.duration && draft.localVideo.duration > (movements?.limits.max_duration_seconds ?? 60)) throw new Error('60초 이하 영상을 선택해 주세요.');
    if (previewError) throw new Error('선택한 영상을 재생할 수 없어요. 다른 영상을 선택해 주세요.');
    setProgress(0); const video = draft.video || await uploadVideo(draft.localVideo, setProgress); await persist({ video }); setProgress(null);
    const analysisRequestId = draft.analysis?.status === 'failed' ? Crypto.randomUUID() : draft.analysisRequestId; await persist({ analysisRequestId }); const analysis = await startAnalysis(video.id, draft.setup, analysisRequestId); await persist({ analysis });
  });
  const save = () => void perform(async () => {
    const input = snapshotSubmission<SessionInput>({
      request_id: draft.requestId,
      captured_at: draft.capturedAt,
      movement_id: draft.setup.movement_id ?? 'shoulder_flexion',
      setup: draft.setup,
      video_id: draft.video?.id ?? null,
      analysis_id: draft.analysis?.id ?? null,
      symptoms: draft.symptoms,
    }, draft.pendingSave);

    // Persist before HTTP so an ambiguous response can be retried unchanged.
    await persist({ pendingSave: input });
    try {
      const record = await saveSession(input);
      try {
        await reset();
      } catch {
        throw new Error('서버에 기록은 저장됐어요. 기기 초안을 정리하지 못했으므로 같은 기록 저장을 다시 시도해 주세요. 중복 기록은 생성되지 않아요.');
      }
      router.push(`/records/${record.id}`);
    } catch (e) {
      if (e instanceof ApiError && canEditRejectedSubmission(e.status)) {
        await persist({ pendingSave: null });
      }
      throw e;
    }
  });
  const locked = !!draft.pendingSave; const groups = selectedGroups(draft.symptoms.pain_regions) as string[];
  const movementId = draft.setup.movement_id ?? 'shoulder_flexion';
  const front = isFrontView(movementId);
  const description = movements?.movements.find(m => m.id === movementId);
  const referenceMode = draft.setup.reference_mode ?? 'none';
  if (!ready) return <Page title="초안 불러오는 중">
<ActivityIndicator color={theme.action.primary} />
</Page>;
  return <Page title="움직임 기록하기" subtitle="영상과 증상을 함께 기록해요. 분석이 어려워도 증상은 저장할 수 있어요.">
    <View style={styles.row}>{['촬영 안내', '영상·분석', '증상·저장'].map((label, index) => <Chip key={label} label={`${index + 1}. ${label}`} active={draft.step === index + 1} disabled={busy} onPress={() => update({ step: index + 1 })} />)}</View>
    <ErrorText message={storageError} />
<ErrorText message={error} />
    {locked && <Card title="저장 응답을 확인 중인 초안">
<Text style={styles.text}>중복 기록을 방지하기 위해 입력 내용을 고정했어요. 아래에서 같은 내용으로 저장을 다시 시도해 주세요.</Text>
<Button title="같은 기록 저장 재시도" onPress={save} busy={busy} />
</Card>}
    {draft.step === 1 && <View pointerEvents={locked || busy ? 'none' : 'auto'} style={{ gap: theme.space[18] }}>
      <Card title="동작">
<Text style={styles.heading}>{description?.name || '팔 앞으로 들기'}</Text>
<Text style={styles.text}>{description?.description || '측면에서 팔을 앞으로 들어 올리는 움직임을 기록해요. 선택한 흉곽 표식 사용 여부에 따라 제공되는 지표가 달라져요.'}</Text>
<View style={styles.row}>{movements?.movements.filter(m => m.enabled).map(m => <Chip key={m.id} label={m.name} active={movementId === m.id} disabled={!!draft.video} onPress={() => setup({ movement_id: m.id as MovementId, ...(isFrontView(m.id) ? { reference_mode: 'none', capture_protocol: undefined } : {}) })} />)}</View>
<Text style={styles.label}>측정할 팔</Text>
<View style={styles.row}>{(['left', 'right'] as const).map(side => <Chip key={side} label={side === 'left' ? '왼팔' : '오른팔'} active={draft.setup.side === side} disabled={!!draft.video} onPress={() => setup({ side })} />)}</View>
</Card>
      <Card title="촬영 전 상태">
<PainField label="촬영 전 어깨 통증" value={draft.symptoms.pain_before} onChange={pain_before => symptoms({ pain_before })} />
<Text style={styles.muted}>지금 느끼는 통증을 기록해요. 입력하지 않아도 촬영할 수 있어요.</Text>
</Card>
      <Card title="휴대폰과 몸 위치">
{!front && <><Text style={styles.label}>흉곽 기준 표식 (선택)</Text>
<View style={styles.row}>{(['none', 'aruco_pair'] as const).map(reference_mode => <Chip key={reference_mode} label={reference_mode === 'none' ? '표식 없이 촬영' : 'ArUco 표식 2개 사용'} active={referenceMode === reference_mode} disabled={!!draft.video} onPress={() => setup({ reference_mode })} />)}</View></>}
<View style={{ height: 260, width: 146, alignSelf: 'center', backgroundColor: theme.camera.background, borderRadius: theme.radius[12], overflow: 'hidden' }}>
<FramingGuide facing={draft.setup.facing_direction} referenceMode={referenceMode} side={draft.setup.side} view={isExternalRotation(movementId) ? 'external_rotation' : front ? 'front' : 'side'} />
</View>
<CaptureInstructions referenceMode={referenceMode} movementId={movementId} side={draft.setup.side} />
<Text style={styles.muted}>거리·가이드 위치는 예비 촬영 기준이며 의료적 정상 자세 기준이 아니에요. 시선은 몸이 향한 방향의 눈높이에 두세요.</Text>
{!front && <><Text style={styles.label}>영상에서 얼굴이 향하는 방향</Text>
<View style={styles.row}>{(['left', 'right'] as const).map(facing_direction => <Chip key={facing_direction} label={facing_direction === 'left' ? '화면 왼쪽' : '화면 오른쪽'} disabled={!!draft.video} active={draft.setup.facing_direction === facing_direction} onPress={() => setup({ facing_direction })} />)}</View></>}
<Field label="바닥부터 렌즈 중심 높이 (cm, 선택)" keyboardType="decimal-pad" editable={!draft.video} value={draft.setup.lens_height_cm?.toString() ?? ''} onChangeText={v => setup({ lens_height_cm: v === '' ? null : Number(v) || null })} />
<Field label="렌즈에서 참여자까지 거리 (cm, 선택)" keyboardType="decimal-pad" editable={!draft.video} value={draft.setup.distance_cm?.toString() ?? ''} onChangeText={v => setup({ distance_cm: v === '' ? null : Number(v) || null })} />
<CheckRow label="휴대폰을 고정했어요" value={draft.setup.tripod_used} disabled={!!draft.video} onChange={tripod_used => setup({ tripod_used })} />
<CheckRow label={front ? '정면에서 양팔이 보이는지 확인했어요' : '정측면에서 측정 팔이 보이는지 확인했어요'} value={draft.setup.side_view_confirmed} disabled={!!draft.video} onChange={side_view_confirmed => setup({ side_view_confirmed })} />
<CheckRow label="휴대폰이 수평인지 확인했어요" value={draft.setup.level_confirmed} disabled={!!draft.video} onChange={level_confirmed => setup({ level_confirmed })} />
<Text style={styles.label}>촬영 조명</Text>
<View style={styles.row}>{[['', '미입력'], ['normal', '일반'], ['dim', '어두움'], ['backlit', '역광']].map(([lighting, label]) => <Chip key={lighting} label={label} disabled={!!draft.video} active={draft.setup.lighting === lighting} onPress={() => setup({ lighting })} />)}</View>
<Text style={styles.label}>촬영 복장</Text>
<View style={styles.row}>{[['', '미입력'], ['fitted', '몸에 맞는 옷'], ['loose', '헐렁한 옷'], ['other', '기타']].map(([clothing, label]) => <Chip key={clothing} label={label} disabled={!!draft.video} active={draft.setup.clothing === clothing} onPress={() => setup({ clothing })} />)}</View>
<Field label="촬영 조건 메모" value={draft.setup.notes} editable={!draft.video} onChangeText={notes => setup({ notes })} />
</Card>
      <Button title="카메라로 촬영" onPress={() => setCamera(true)} />
<Button title="파일에서 영상 선택" secondary onPress={pick} />
<Button title="영상 없이 증상 입력" secondary onPress={() => update({ step: 3 })} />
      {!!draft.video && <Text style={styles.muted}>업로드한 영상의 촬영 조건은 고정돼요. 다른 조건은 새 기록에서 입력해 주세요.</Text>}
    </View>}
    {draft.step === 2 && <>
      <Card title="선택한 영상">{draft.localVideo ? <>
<VideoPreview key={draft.localVideo.uri} uri={draft.localVideo.uri} onDuration={onDuration} onError={onPreviewError} />
<Text style={styles.text}>{draft.localVideo.name}</Text>
<Text style={styles.muted}>{draft.localVideo.duration ? `${draft.localVideo.duration.toFixed(1)}초` : '길이 확인 중'} · {(draft.localVideo.size / 1024 / 1024).toFixed(1)}MiB</Text>
<ErrorText message={previewError} />{(draft.localVideo.duration ?? 0) > 60 && <ErrorText message="60초를 초과한 영상이에요. 다른 영상을 선택해 주세요." />}</> : <Text style={styles.muted}>선택한 영상이 없어요.</Text>}<Text style={styles.muted}>MP4·MOV·M4V / H.264·HEVC / 60초·200MiB 이하. 서버에서 실제 영상 전체를 읽을 수 있는지도 확인해요.</Text>
<CaptureInstructions referenceMode={referenceMode} movementId={movementId} side={draft.setup.side} compact />
<Button title="다시 선택" onPress={pick} disabled={busy || locked} secondary />
<Button title="다시 촬영" onPress={() => setCamera(true)} disabled={busy || locked} secondary />
        {progress !== null && <Text style={styles.text}>{progress < 100 ? `업로드 중 ${progress}%` : '전송 완료 · 서버에서 영상 검증 중'}</Text>}
        <Button title={draft.video ? '분석 요청 다시 시도' : '업로드하고 분석하기'} onPress={upload} busy={busy} disabled={locked || !draft.localVideo || !!previewError || (draft.localVideo?.duration ?? 0) > 60 || (!!draft.analysis && draft.analysis.status !== 'failed')} />
      </Card>
<AnalysisCards analysis={draft.analysis} />
<Button title="증상 입력으로" onPress={() => update({ step: 3 })} disabled={busy} />
    </>}
    {draft.step === 3 && <>
      <View pointerEvents={locked || busy ? 'none' : 'auto'} style={{ gap: theme.space[18] }}>
        <Card title="어깨 통증">
<PainField label="촬영 전 어깨 통증" value={draft.symptoms.pain_before} onChange={pain_before => symptoms({ pain_before })} />
<PainField label="동작 중 가장 심한 어깨 통증" value={draft.symptoms.pain_during} onChange={pain_during => symptoms({ pain_during })} />
<Text style={styles.muted}>영상 각도에서 통증을 추정하지 않아요. 느낀 정도를 직접 입력해 주세요.</Text>
</Card>
        <Card title="아픈 부위와 강도">
<View onLayout={e => setBodyWidth(e.nativeEvent.layout.width)}>{bodyWidth > 0 && <BodyChart selected={draft.symptoms.pain_regions} onToggle={(id: string) => (() => { const pain_regions = toggle(draft.symptoms.pain_regions, id); const activeGroups = selectedGroups(pain_regions); symptoms({ pain_regions, group_pain: Object.fromEntries(Object.entries(draft.symptoms.group_pain).filter(([group]) => activeGroups.includes(group))) }); })()} width={bodyWidth} />}</View>
<Text style={styles.muted}>{draft.symptoms.pain_regions.map(regionLabel).join(', ') || '선택한 부위가 없어요.'}</Text>{groups.map(group => <PainField key={group} label={(GROUP_LABELS as Record<string, string>)[group]} value={draft.symptoms.group_pain[group] ?? null} onChange={value => symptoms({ group_pain: { ...draft.symptoms.group_pain, [group]: value } })} />)}{(['neck_pain', 'arm_tingling'] as const).map(key => <View key={key} style={{ gap: theme.space[8] }}>
<Text style={styles.label}>{key === 'neck_pain' ? '동반 목 통증' : '팔 저림'}</Text>
<View style={styles.row}>{[true, false, null].map(value => <Chip key={String(value)} label={value === true ? '있음' : value === false ? '없음' : '미입력'} active={draft.symptoms[key] === value} onPress={() => symptoms({ [key]: value })} />)}</View>
</View>)}</Card>
        <Card title="상황과 관리 기록">
<Text style={styles.label}>아팠던 상황</Text>
<View style={styles.row}>{['팔을 들 때', '일할 때', '쉬고 있을 때', '잠잘 때'].map(value => <Chip key={value} label={value} active={draft.symptoms.situations.includes(value)} onPress={() => symptoms({ situations: toggle(draft.symptoms.situations, value) })} />)}</View>
<Text style={styles.label}>최근 치료·관리</Text>
<View style={styles.row}>{['물리치료', '진통제 복용', '스트레칭', '휴식'].map(value => <Chip key={value} label={value} active={draft.symptoms.treatments.includes(value)} onPress={() => symptoms({ treatments: toggle(draft.symptoms.treatments, value) })} />)}</View>
<Field label="최근 운동" value={draft.symptoms.exercise} onChangeText={exercise => symptoms({ exercise })} />
<Field label="메모" multiline value={draft.symptoms.notes} onChangeText={notes => symptoms({ notes })} />
<Field label="촬영 시각 (시간대 포함 ISO 형식)" value={draft.capturedAt} onChangeText={capturedAt => update({ capturedAt })} autoCapitalize="none" />
<Text style={styles.muted}>기본값은 영상 선택·촬영 시각이에요. 과거 영상은 실제 촬영 시각으로 바꿔 주세요. 형식: YYYY-MM-DDTHH:mm:ss+09:00</Text>
</Card>
      </View>
      {!draft.video && draft.localVideo && <Text style={styles.muted}>영상이 아직 서버에 업로드되지 않았어요. 지금 저장하면 증상 기록만 저장돼요.</Text>}
      <Button title={locked ? '같은 기록 저장 재시도' : draft.video ? '영상·증상 기록 저장' : '증상 기록 저장'} onPress={save} busy={busy} />
    </>}
    <Button title="초안 비우고 새로 작성" secondary disabled={busy} onPress={() => Alert.alert('초안 비우기', '이 기기에 작성 중인 입력과 영상 연결을 초기화할까요? 서버에 이미 저장된 기록은 유지돼요.', [{ text: '취소', style: 'cancel' }, { text: '초안 비우기', style: 'destructive', onPress: () => void perform(reset) }])} />
    <CameraRecorder visible={camera} movementId={movementId} side={draft.setup.side} facingDirection={draft.setup.facing_direction} referenceMode={referenceMode} onClose={() => setCamera(false)} onRecorded={recorded} />
  </Page>;
}
