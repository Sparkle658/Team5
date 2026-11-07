import { theme } from '../theme';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Speech from 'expo-speech';
import { DeviceMotion } from 'expo-sensors';
import { FramingGuide } from './FramingGuide';
import { CaptureInstructions } from './CaptureInstructions';
import { containFrame } from '../lib/recording-helpers';
import { CAPTURE_PROTOCOL, isFrontView, movementCopy, type CaptureReferenceMode } from '../lib/capture-protocol';
import { levelState, summarizeRoll, tiltFromGravity, type DeviceCapture, type Tilt } from '../lib/device-level';

const CUE_TIMEOUT_MS = 5000;
const MOTION_INTERVAL_MS = 100;

export type RecordedCapture = DeviceCapture & { side_view_confirmed: boolean };
type Props = { visible: boolean; movementId?: string; side?: 'left' | 'right'; facingDirection?: 'left' | 'right'; referenceMode?: CaptureReferenceMode; onClose: () => void; onRecorded: (uri: string, interrupted?: boolean, capture?: RecordedCapture) => void };
export default function CameraRecorder({ visible, movementId, side = 'right', facingDirection, referenceMode = 'none', onClose, onRecorded }: Props) {
  const copy = movementCopy(movementId);
  const frontView = isFrontView(movementId);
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
  recordedHandler.current = onRecorded;
  // Live phone tilt for the level indicator; roll samples are kept only while recording.
  const [tilt, setTilt] = useState<Tilt | null>(null);
  const [motionUnavailable, setMotionUnavailable] = useState(false);
  const rollSamples = useRef<number[]>([]);
  const [viewConfirmed, setViewConfirmed] = useState(false);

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
    if (!visible) {
      finish(true);
      setReady(false);
      setViewConfirmed(false);
    }
    return () => {
      cancel.current = true;
      clearTimers();
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !permission?.granted) return;
    let subscription: { remove: () => void } | null = null;
    let stopped = false;
    void DeviceMotion.isAvailableAsync().then(available => {
      if (stopped) return;
      if (!available) { setMotionUnavailable(true); return; }
      DeviceMotion.setUpdateInterval(MOTION_INTERVAL_MS);
      subscription = DeviceMotion.addListener(({ accelerationIncludingGravity }) => {
        const next = accelerationIncludingGravity ? tiltFromGravity(accelerationIncludingGravity) : null;
        setTilt(next);
        if (next && stageRef.current === 'recording') rollSamples.current.push(next.roll);
      });
    }).catch(() => { if (!stopped) setMotionUnavailable(true); });
    return () => { stopped = true; subscription?.remove(); setTilt(null); };
  }, [visible, permission?.granted]);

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
    rollSamples.current = [];
    baselineReached.current = false;
    baselineWaiter.current = null;
    setMoving(false);
    void runMovementCues();
    try {
      const result = await camera.current.recordAsync({
        maxDuration: CAPTURE_PROTOCOL.maxRecordingSeconds,
        ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : {}),
      });
      if (!cancel.current && result?.uri) {
        clearTimers();
        recordedHandler.current(result.uri, interrupted.current, { ...summarizeRoll(rollSamples.current), side_view_confirmed: viewConfirmed });
      }
    } catch (e) {
      if (!cancel.current) {
        setError(e instanceof Error ? e.message : '촬영하지 못했어요. 저장 공간과 권한을 확인해 주세요.');
      }
    } finally {
      clearTimers();
      active.current = false;
      stageRef.current = 'ready';
      setStage('ready');
    }
  };

  const begin = () => {
    if (active.current || !ready || !viewConfirmed) return;
    active.current = true;
    cancel.current = false;
    interrupted.current = false;
    setError('');
    setCountdown(CAPTURE_PROTOCOL.setupSeconds);
    setStage('countdown');
    stageRef.current = 'countdown';
    say(frontView ? '10초 뒤 촬영합니다. 카메라를 정면으로 마주 보고 서 주세요.' : '10초 뒤 촬영합니다. 측정할 팔이 카메라 쪽으로 오게 옆으로 서 주세요.');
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
    await sayAndWait(`촬영을 시작합니다. 팔을 내리고 ${CAPTURE_PROTOCOL.baselineSeconds}초간 정지해 주세요.`);
    if (!live()) return;
    await wait(CAPTURE_PROTOCOL.cueGapSeconds * 1000);
    if (!live()) return;
    await waitForBaseline();
    if (!live()) return;
    setMoving(true);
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
  const level = tilt ? levelState(tilt) : null;
  const levelText = motionUnavailable ? '수평 센서를 사용할 수 없어요'
    : !tilt || !level ? '수평 확인 중'
    : level === 'flat' ? '휴대폰을 세로로 세워 주세요'
    : level === 'tilted' ? `기울기 ${Math.abs(tilt.roll).toFixed(1)}° · 수평을 맞춰 주세요`
    : level === 'pitched' ? `수평 ${Math.abs(tilt.roll).toFixed(1)}° · 앞뒤로 기울이지 말고 세워 주세요`
    : `수평 ${Math.abs(tilt.roll).toFixed(1)}° ✓`;
  const viewLabel = frontView ? '카메라를 정면으로 마주 보고 섰어요' : `측정할 ${side === 'left' ? '왼팔' : '오른팔'}이 카메라 쪽으로 보이게 옆으로 섰어요`;
  const canStart = ready && viewConfirmed;
  return <Modal visible={visible} animationType="slide" onRequestClose={() => { finish(true); onClose(); }}>
    <SafeAreaView style={s.screen}>
      <View style={s.header}><Text style={s.title}>{copy.title}</Text><Pressable accessibilityLabel="카메라 닫기" onPress={() => { finish(true); onClose(); }}><Text style={s.close}>닫기</Text></Pressable></View>
      {!permission?.granted ? <View style={s.permission}><Text style={s.text}>후면 카메라 사용을 허용해 주세요. 영상에는 음성을 녹음하지 않아요.</Text><Pressable style={s.button} onPress={() => permission?.canAskAgain === false ? Linking.openSettings() : requestPermission()}><Text style={s.buttonText}>카메라 권한 허용</Text></Pressable></View> : <>
        <View style={s.previewSpace} onLayout={e => setSize(e.nativeEvent.layout)}>
          {visible && width > 0 && <View style={{ width, height: frame.height, overflow: 'hidden' }}>
            <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" mirror={false} mode="video" mute zoom={0} selectedLens={Platform.OS === 'ios' ? 'AVCaptureDeviceTypeBuiltInWideAngleCamera' : undefined} ratio="16:9" videoQuality="1080p" videoStabilizationMode="off" onCameraReady={() => setReady(true)} onMountError={e => { setReady(false); setError(e.message); }} onRecordingProgress={recordingProgress} />
            <FramingGuide facing={guideDirection} referenceMode={referenceMode} view={frontView ? 'front' : 'side'} side={side} />
            {stage === 'countdown' && <View style={s.counter}><Text style={s.counterText}>{countdown}</Text></View>}
            <View accessibilityLiveRegion="polite" style={[s.levelPill, level === 'level' ? s.levelOk : s.levelWarn]}><Text style={s.levelText}>{levelText}</Text></View>
          </View>}
        </View>
        <ScrollView style={s.instructions} contentContainerStyle={{ gap: theme.space[4], paddingBottom: theme.space[8] }}>
          {!facingDirection && !frontView && <View style={s.directionRow}>
            {(['left', 'right'] as const).map(direction => <Pressable key={direction} accessibilityRole="button" accessibilityState={{ selected: guideDirection === direction, disabled: stage !== 'ready' }} disabled={stage !== 'ready'} onPress={() => setLocalFacingDirection(direction)} style={[s.directionButton, guideDirection === direction && s.directionSelected, stage !== 'ready' && { opacity: 0.5 }]}>
              <Text style={s.text}>{direction === 'left' ? '오른쪽 얼굴' : '왼쪽 얼굴'}</Text>
            </Pressable>)}
          </View>}
          <CaptureInstructions referenceMode={referenceMode} movementId={movementId} appearance="dark" compact />
          <Text style={s.hint}>위·아래로 스크롤해 안내를 확인해요. 녹화 버튼은 아래에 고정되어 있어요.</Text>
          {speechUnavailable && <Text style={s.hint}>음성 안내를 사용할 수 없어요. 화면의 준비 시간과 동작 순서를 먼저 확인해 주세요.</Text>}
          <Pressable disabled={stage !== 'ready'} accessibilityRole="button" accessibilityState={{ disabled: stage !== 'ready' }} onPress={() => say('안내 음성이 들리면 촬영을 시작해 주세요.')}><Text style={[s.link, stage !== 'ready' && { opacity: 0.5 }]}>음성 안내 확인</Text></Pressable>
        </ScrollView>
        {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
        <View style={s.controls}>
          {stage === 'ready' && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: viewConfirmed }} onPress={() => setViewConfirmed(value => !value)} style={s.checkRow}>
            <View style={[s.checkBox, viewConfirmed && s.checkBoxOn]}>{viewConfirmed && <Text style={s.checkMark}>✓</Text>}</View>
            <Text style={[s.text, s.flex1]}>{viewLabel}</Text>
          </Pressable>}
          <Text style={s.text}>{stage === 'recording' ? `${seconds}초 / 최대 ${CAPTURE_PROTOCOL.maxRecordingSeconds}초 · ${!moving ? '팔을 내리고 편하게 정지' : '음성에 맞춰 천천히 올리기·내리기, 5회 목표'}` : stage === 'countdown' ? `${countdown}초 후 촬영 시작 · 고개를 돌려 화면을 보지 마세요` : (frontView ? '머리·양어깨·팔과 손끝의 전체 궤적을 확인해 주세요.' : '머리·아래 갈비뼈·팔과 손끝의 전체 궤적을 확인해 주세요.')}</Text>
          <Pressable disabled={!canStart && stage === 'ready'} style={[s.button, !canStart && stage === 'ready' && { opacity: 0.4 }]} onPress={stage === 'recording' ? () => finish(false) : stage === 'countdown' ? () => finish(true) : begin}><Text style={s.buttonText}>{stage === 'recording' ? '촬영 종료' : stage === 'countdown' ? '준비 취소' : !viewConfirmed ? '위 항목을 확인해 주세요' : `${CAPTURE_PROTOCOL.setupSeconds}초 후 촬영 시작`}</Text></Pressable>
        </View>
      </>}
    </SafeAreaView>
  </Modal>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: theme.camera.background }, header: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.space[8], padding: theme.space[14] }, title: { color: theme.camera.text, fontSize: theme.fontSize[17], fontWeight: theme.fontWeight[700], flex: 1 }, close: { color: theme.camera.accent, padding: theme.space[5] }, previewSpace: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 80 }, counter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, counterText: { fontSize: theme.fontSize[64], color: theme.camera.text, fontWeight: theme.fontWeight[700] }, instructions: { maxHeight: 160, flexShrink: 1, marginHorizontal: theme.space[16], marginTop: theme.space[8] }, directionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[8], marginBottom: theme.space[4] }, directionButton: { borderWidth: 1, borderColor: theme.camera.outline, borderRadius: theme.radius[12], paddingHorizontal: theme.space[10], paddingVertical: theme.space[8] }, directionSelected: { borderColor: theme.camera.accent, backgroundColor: theme.camera.selection }, text: { color: theme.camera.text, fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21] }, hint: { color: theme.camera.muted, fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[17] }, link: { color: theme.camera.accent, paddingVertical: theme.space[8] }, controls: { padding: theme.space[14], gap: theme.space[10], flexShrink: 0 }, button: { backgroundColor: theme.action.primary, borderRadius: theme.radius[16], padding: theme.space[16], alignItems: 'center', minHeight: 50 }, buttonText: { color: theme.camera.text, fontWeight: theme.fontWeight[700], fontSize: theme.fontSize[16] }, error: { color: theme.feedback.errorOnDark, marginHorizontal: theme.space[16] }, permission: { padding: theme.space[24], gap: theme.space[20] }, levelPill: { position: 'absolute', top: theme.space[8], alignSelf: 'center', borderRadius: theme.radius[12], paddingHorizontal: theme.space[10], paddingVertical: theme.space[5] }, levelOk: { backgroundColor: theme.action.primary }, levelWarn: { backgroundColor: theme.camera.badge, borderWidth: 1, borderColor: theme.feedback.errorOnDark }, levelText: { color: theme.camera.text, fontSize: theme.fontSize[13], fontWeight: theme.fontWeight[700] }, checkRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[10] }, checkBox: { width: 22, height: 22, borderRadius: theme.radius[4], borderWidth: 1.5, borderColor: theme.camera.outline, alignItems: 'center', justifyContent: 'center' }, checkBoxOn: { backgroundColor: theme.action.primary, borderColor: theme.action.primary }, checkMark: { color: theme.camera.text, fontWeight: theme.fontWeight[700] }, flex1: { flex: 1 } });
