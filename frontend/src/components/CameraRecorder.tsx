import { theme } from '../theme';
import GuidedFlexionRecorder from './GuidedFlexionRecorder';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Speech from 'expo-speech';
import { FramingGuide } from './FramingGuide';
import { LevelIndicator } from './LevelIndicator';
import { CaptureInstructions } from './CaptureInstructions';
import { containFrame } from '../lib/recording-helpers';
import { CAPTURE_PROTOCOL, EXTERNAL_ROTATION_REPETITIONS, isExternalRotation, isFrontView, movementCopy, type CaptureReferenceMode } from '../lib/capture-protocol';
import type { DeviceCapture } from '../lib/device-level';
import { useDeviceLevel } from '../lib/useDeviceLevel';

const CUE_TIMEOUT_MS = 5000;

// device: phone roll measured while recording. side_view_confirmed: only the abduction checklist sets it.
export type RecordingTimes = { startedAt: string; endedAt: string; device?: DeviceCapture; side_view_confirmed?: boolean; external_rotation_setup_confirmed?: boolean };
type Props = { visible: boolean; movementId?: string; side?: 'left' | 'right'; facingDirection?: 'left' | 'right'; referenceMode?: CaptureReferenceMode; onClose: () => void; onRecorded: (uri: string, interrupted?: boolean, times?: RecordingTimes) => void };
export default function CameraRecorder(props: Props) {
  if (!props.visible) return null;
  if (!isFrontView(props.movementId)) return <GuidedFlexionRecorder side={props.side} onClose={props.onClose} onRecorded={props.onRecorded} />;
  return <LegacyCameraRecorder {...props} />;
}

function LegacyCameraRecorder({ visible, movementId, side = 'right', facingDirection, referenceMode = 'none', onClose, onRecorded }: Props) {
  const copy = movementCopy(movementId);
  const frontView = isFrontView(movementId);
  const externalRotation = isExternalRotation(movementId);
  const [localFacingDirection, setLocalFacingDirection] = useState<'left' | 'right'>('right');
  const guideDirection = facingDirection ?? localFacingDirection;
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [stage, setStage] = useState<'ready' | 'countdown' | 'recording'>('ready');
  const [countdown, setCountdown] = useState<number>(CAPTURE_PROTOCOL.setupSeconds);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const cancel = useRef(false);
  const interrupted = useRef(false);
  // Set once three seconds have actually been recorded; the cue sequence waits on it.
  const baselineReached = useRef(false);
  const baselineWaiter = useRef<(() => void) | null>(null);
  const [moving, setMoving] = useState(false);
  const stageRef = useRef(stage);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cueRun = useRef(0);
  const active = useRef(false);
  const [speechUnavailable, setSpeechUnavailable] = useState(false);
  const recordedHandler = useRef(onRecorded);
  useEffect(() => { recordedHandler.current = onRecorded; }, [onRecorded]);
  const level = useDeviceLevel(visible && !!permission?.granted);
  // The motion sensor cannot tell which way the person faces, so placement stays a checklist item.
  const [viewConfirmed, setViewConfirmed] = useState(false);
  const [postureConfirmed, setPostureConfirmed] = useState(false);
  const [currentCue, setCurrentCue] = useState('');

  const clearTimers = () => {
    // Invalidates any cue sequence still awaiting speech, so it cannot resume in a later recording.
    cueRun.current += 1;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    try {
      void Speech.stop().catch(() => {});
    } catch {
      // Speech is optional; failure must not interrupt video capture.
    }
  };

  const say = (text: string) => {
    try {
      Speech.speak(text, {
        language: 'ko-KR',
        rate: 1,
        onError: () => setSpeechUnavailable(true),
      });
    } catch {
      setSpeechUnavailable(true);
    }
  };

  const finish = (discard: boolean) => {
    if (discard) cancel.current = true;
    clearTimers();
    if (stageRef.current === 'recording') {
      try {
        camera.current?.stopRecording();
      } catch {
        setError('촬영 종료를 확인하지 못했어요. 저장된 영상이 있으면 미리보기에 표시해요.');
      }
      // Keep the recording locked until recordAsync resolves; accept a partial
      // file on backgrounding, but discard only after explicit cancellation.
      return;
    }
    cancel.current = true;
    stageRef.current = 'ready';
    setStage('ready');
    active.current = false;
  };

  useEffect(() => {
    return () => {
      cancel.current = true;
      clearTimers();
    };
  }, [visible]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' || !active.current) return;
      if (stageRef.current === 'recording') {
        interrupted.current = true;
        finish(false);
      } else {
        finish(true);
        setError('촬영 준비가 중단됐어요. 준비되면 다시 시작해 주세요.');
      }
    });
    return () => subscription.remove();
  }, []);

  const record = async () => {
    if (cancel.current || !camera.current) return;
    stageRef.current = 'recording';
    setStage('recording');
    setSeconds(0);
    baselineReached.current = false;
    baselineWaiter.current = null;
    setMoving(false);
    level.startSampling();
    void runMovementCues();
    try {
      const startedAt = new Date().toISOString();
      const result = await camera.current.recordAsync({
        maxDuration: CAPTURE_PROTOCOL.maxRecordingSeconds,
        ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : {}),
      });
      const endedAt = new Date().toISOString();
      const device = level.stopSampling();
      if (!cancel.current && result?.uri) {
        clearTimers();
        recordedHandler.current(result.uri, interrupted.current, { startedAt, endedAt, device, side_view_confirmed: viewConfirmed,
          ...(externalRotation ? { external_rotation_setup_confirmed: viewConfirmed && postureConfirmed } : {}) });
      }
    } catch (e) {
      if (!cancel.current) {
        setError(e instanceof Error ? e.message : '촬영하지 못했어요. 저장 공간과 권한을 확인해 주세요.');
      }
    } finally {
      level.stopSampling();
      clearTimers();
      active.current = false;
      stageRef.current = 'ready';
      setStage('ready');
    }
  };

  const begin = () => {
    if (active.current || !ready || !viewConfirmed || (externalRotation && !postureConfirmed)) return;
    active.current = true;
    cancel.current = false;
    interrupted.current = false;
    setError('');
    setCountdown(CAPTURE_PROTOCOL.setupSeconds);
    setStage('countdown');
    stageRef.current = 'countdown';
    say(externalRotation ? '10초 뒤 촬영합니다. 측정할 팔꿈치를 굽혀 옆구리에 붙이고, 반대 팔은 내려 주세요.' : frontView ? '10초 뒤 촬영합니다. 카메라를 정면으로 마주 보고 서 주세요.' : '10초 뒤 촬영합니다. 측정할 팔이 카메라 쪽으로 오게 옆으로 서 주세요.');
    for (let n = 1; n <= CAPTURE_PROTOCOL.setupSeconds; n++) {
      timers.current.push(setTimeout(() => {
        if (cancel.current) return;
        setCountdown(CAPTURE_PROTOCOL.setupSeconds - n);
        if (n === CAPTURE_PROTOCOL.setupSeconds) void record();
      }, n * 1000));
    }
  };
  const wait = (ms: number) => new Promise<void>(resolve => { timers.current.push(setTimeout(resolve, ms)); });

  // Resolves when the cue has been spoken; the timeout covers engines that never report completion.
  const sayAndWait = (text: string) => new Promise<void>(resolve => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    timers.current.push(setTimeout(done, CUE_TIMEOUT_MS));
    try {
      Speech.speak(text, {
        language: 'ko-KR',
        rate: 1,
        onDone: done,
        onStopped: done,
        onError: () => { setSpeechUnavailable(true); done(); },
      });
    } catch {
      setSpeechUnavailable(true);
      done();
    }
  });

  const waitForBaseline = () => baselineReached.current
    ? Promise.resolve()
    : new Promise<void>(resolve => { baselineWaiter.current = resolve; });

  // Every cue waits for the previous one to finish speaking, then cueGapSeconds of silence.
  const runMovementCues = async () => {
    const run = cueRun.current;
    const live = () => run === cueRun.current && !cancel.current && !interrupted.current;
    const baselineCue = externalRotation ? '촬영을 시작합니다. 준비한 자세로 정지해 주세요.' : `촬영을 시작합니다. 팔을 내리고 ${CAPTURE_PROTOCOL.baselineSeconds}초간 정지해 주세요.`;
    setCurrentCue(externalRotation ? '팔꿈치 90° · 반대 팔은 아래로 · 시작 자세 정지' : '팔을 내리고 편하게 정지');
    await sayAndWait(baselineCue);
    if (!live()) return;
    await wait(CAPTURE_PROTOCOL.cueGapSeconds * 1000);
    if (!live()) return;
    await waitForBaseline();
    if (!live()) return;
    setMoving(true);
    if (externalRotation) {
      // These are collection timings, not thresholds for disease or repetition validity.
      for (let i = 0; i < EXTERNAL_ROTATION_REPETITIONS; i++) {
        for (const cue of [
          { text: '바깥으로 돌려 주세요.', label: '팔꿈치를 붙이고 바깥으로', seconds: 2 },
          { text: '잠깐 멈추세요.', label: '가능한 끝 자세에서 멈춤', seconds: 1 },
          { text: '처음 자세로 돌아오세요.', label: '처음 자세로 돌아오기', seconds: 2 },
        ]) {
          if (!live()) return;
          setCurrentCue(`${i + 1}/${EXTERNAL_ROTATION_REPETITIONS}회 안내 · ${cue.label}`);
          await sayAndWait(cue.text);
          if (!live()) return;
          await wait(cue.seconds * 1000);
        }
      }
      if (!live()) return;
      setCurrentCue('촬영을 마무리하고 있어요');
      await sayAndWait('촬영이 끝났어요.');
      if (live()) finish(false);
      return;
    }
    for (let i = 0; i < CAPTURE_PROTOCOL.targetRepetitions; i++) {
      for (const text of [copy.raise, copy.lower]) {
        if (!live()) return;
        await sayAndWait(text);
        if (!live()) return;
        await wait(CAPTURE_PROTOCOL.cueGapSeconds * 1000);
      }
    }
    if (live()) say('모두 끝났어요. 촬영 종료 버튼을 눌러 주세요.');
  };

  const recordingProgress = ({ duration }: { duration: number }) => {
    setSeconds(Math.floor(duration));
    // Native media duration, not a JS timer: the baseline must contain three
    // recorded seconds even if the recorder takes time to start.
    if (duration >= CAPTURE_PROTOCOL.baselineSeconds && !baselineReached.current) {
      baselineReached.current = true;
      baselineWaiter.current?.();
      baselineWaiter.current = null;
    }
  };

  const frame = containFrame(size.width, size.height, 9, 16);
  const width = frame.width;
  const viewLabel = frontView ? '카메라를 정면으로 마주 보고 섰어요' : `측정할 ${side === 'left' ? '왼팔' : '오른팔'}이 카메라 쪽으로 보이게 옆으로 섰어요`;
  const canStart = ready && viewConfirmed && (!externalRotation || postureConfirmed);
  return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { finish(true); onClose(); }}>
    {/* A native modal measures insets in its own window, not the screen beneath it. */}
    <SafeAreaProvider>
    <SafeAreaView style={s.screen}>
      {visible && <StatusBar style="light" />}
      <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="카메라 닫기" style={s.closeButton} onPress={() => { finish(true); onClose(); }}><Text style={s.close}>닫기</Text></Pressable><Text accessibilityRole="header" style={s.title}>{copy.title}</Text></View>
      {!permission?.granted ? <ScrollView contentContainerStyle={s.permission}><Text style={s.text}>{externalRotation ? '전면' : '후면'} 카메라 사용을 허용해 주세요. 영상에는 음성을 녹음하지 않아요.</Text><Pressable style={s.button} onPress={() => permission?.canAskAgain === false ? Linking.openSettings() : requestPermission()}><Text style={s.buttonText}>카메라 권한 허용</Text></Pressable></ScrollView> : <>
        <View style={s.previewSpace} onLayout={e => setSize(e.nativeEvent.layout)}>
          {visible && width > 0 && <View style={{ width, height: frame.height, overflow: 'hidden' }}>
            <CameraView ref={camera} style={StyleSheet.absoluteFill} facing={externalRotation ? 'front' : 'back'} mirror={false} mode="video" mute zoom={0} selectedLens={Platform.OS === 'ios' && !externalRotation ? 'AVCaptureDeviceTypeBuiltInWideAngleCamera' : undefined} ratio="16:9" videoQuality="1080p" videoStabilizationMode="off" onCameraReady={() => setReady(true)} onMountError={e => { setReady(false); setError(e.message); }} onRecordingProgress={recordingProgress} />
            <FramingGuide facing={guideDirection} referenceMode={referenceMode} view={externalRotation ? 'external_rotation' : frontView ? 'front' : 'side'} side={side} />
            {stage === 'countdown' && <View style={s.counter}><Text style={s.counterText}>{countdown}</Text></View>}
            <LevelIndicator tilt={level.tilt} unavailable={level.unavailable} />
          </View>}
        </View>
        <ScrollView style={s.instructions} contentContainerStyle={{ gap: theme.space[4], paddingBottom: theme.space[8] }}>
          {!facingDirection && !frontView && <View style={s.directionRow}>
            {(['left', 'right'] as const).map(direction => <Pressable key={direction} accessibilityRole="button" accessibilityState={{ selected: guideDirection === direction, disabled: stage !== 'ready' }} disabled={stage !== 'ready'} onPress={() => setLocalFacingDirection(direction)} style={[s.directionButton, guideDirection === direction && s.directionSelected, stage !== 'ready' && { opacity: 0.5 }]}>
              <Text style={s.text}>{direction === 'left' ? '오른쪽 얼굴' : '왼쪽 얼굴'}</Text>
            </Pressable>)}
          </View>}
          <CaptureInstructions referenceMode={referenceMode} movementId={movementId} side={side} appearance="dark" compact />
          {speechUnavailable && <Text style={s.hint}>음성 안내를 사용할 수 없어요. 화면의 준비 시간과 동작 순서를 먼저 확인해 주세요.</Text>}
          <Pressable disabled={stage !== 'ready'} accessibilityRole="button" accessibilityState={{ disabled: stage !== 'ready' }} onPress={() => say('안내 음성이 들리면 촬영을 시작해 주세요.')}><Text style={[s.link, stage !== 'ready' && { opacity: 0.5 }]}>음성 안내 확인</Text></Pressable>
          {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
        </ScrollView>
        <View style={s.controls}>
          {stage === 'ready' && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: viewConfirmed }} onPress={() => setViewConfirmed(value => !value)} style={s.checkRow}>
            <View style={[s.checkBox, viewConfirmed && s.checkBoxOn]}>{viewConfirmed && <Text style={s.checkMark}>✓</Text>}</View>
            <Text style={[s.text, s.flex1]}>{viewLabel}</Text>
          </Pressable>}
          {stage === 'ready' && externalRotation && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: postureConfirmed }} onPress={() => setPostureConfirmed(value => !value)} style={s.checkRow}>
            <View style={[s.checkBox, postureConfirmed && s.checkBoxOn]}>{postureConfirmed && <Text style={s.checkMark}>✓</Text>}</View>
            <Text style={[s.text, s.flex1]}>팔꿈치 90°·엄지 위·반대 팔 내리기를 직접 확인했어요</Text>
          </Pressable>}
          {stage !== 'ready' && <Text style={s.text}>{stage === 'recording' ? `${seconds}초 / 최대 ${CAPTURE_PROTOCOL.maxRecordingSeconds}초 · ${externalRotation ? currentCue : !moving ? '팔을 내리고 편하게 정지' : '음성에 맞춰 천천히 올리기·내리기, 5회 목표'}` : `${countdown}초 후 촬영 시작 · 몸통은 정면을 유지해 주세요`}</Text>}
          <Pressable disabled={!canStart && stage === 'ready'} style={[s.button, !canStart && stage === 'ready' && { opacity: 0.4 }]} onPress={stage === 'recording' ? () => finish(false) : stage === 'countdown' ? () => finish(true) : begin}><Text style={s.buttonText}>{stage === 'recording' ? '촬영 종료' : stage === 'countdown' ? '준비 취소' : !canStart ? '위 항목을 확인해 주세요' : `${CAPTURE_PROTOCOL.setupSeconds}초 후 촬영 시작`}</Text></Pressable>
        </View>
      </>}
    </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: theme.camera.background }, header: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[8], padding: theme.space[14] }, title: { color: theme.camera.text, fontSize: theme.fontSize[17], fontWeight: theme.fontWeight[700], flex: 1, minWidth: 0 }, closeButton: { flexShrink: 0, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }, close: { color: theme.camera.accent, padding: theme.space[5] }, previewSpace: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 0 }, counter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, counterText: { fontSize: theme.fontSize[64], color: theme.camera.text, fontWeight: theme.fontWeight[700] }, instructions: { maxHeight: '25%', flexShrink: 1, marginHorizontal: theme.space[16], marginTop: theme.space[8] }, directionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[8], marginBottom: theme.space[4] }, directionButton: { borderWidth: 1, borderColor: theme.camera.outline, borderRadius: theme.radius[12], paddingHorizontal: theme.space[10], paddingVertical: theme.space[8] }, directionSelected: { borderColor: theme.camera.accent, backgroundColor: theme.camera.selection }, text: { color: theme.camera.text, fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21] }, hint: { color: theme.camera.muted, fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[17] }, link: { color: theme.camera.accent, paddingVertical: theme.space[8] }, controls: { padding: theme.space[14], gap: theme.space[10], flexShrink: 0 }, button: { backgroundColor: theme.action.primary, borderRadius: theme.radius[16], padding: theme.space[16], alignItems: 'center', minHeight: 50 }, buttonText: { color: theme.camera.text, fontWeight: theme.fontWeight[700], fontSize: theme.fontSize[16] }, error: { color: theme.feedback.errorOnDark, marginHorizontal: theme.space[16] }, permission: { padding: theme.space[24], gap: theme.space[20] }, checkRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[10] }, checkBox: { width: 22, height: 22, borderRadius: theme.radius[4], borderWidth: 1.5, borderColor: theme.camera.outline, alignItems: 'center', justifyContent: 'center' }, checkBoxOn: { backgroundColor: theme.action.primary, borderColor: theme.action.primary }, checkMark: { color: theme.camera.text, fontWeight: theme.fontWeight[700] }, flex1: { flex: 1 } });
