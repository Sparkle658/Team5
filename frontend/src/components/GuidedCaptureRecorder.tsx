import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import * as Speech from 'expo-speech';
import * as Crypto from 'expo-crypto';
import * as FS from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Square, X } from 'lucide-react-native';
import { CaptureInstructions } from './CaptureInstructions';
import { LevelIndicator } from './LevelIndicator';
import type { RecordingTimes } from './CameraRecorder';
import type { DeviceCapture } from '../lib/device-level';
import { ApiError, captureCheck } from '../lib/api';
import { CAPTURE_PROTOCOL } from '../lib/capture-protocol';
import { assertLive, confirmFraming, FRAMING_POLICY, guarded, guardedResource, guideFlexionRepetitions, guideExternalRotationRepetitions, guideAbductionRepetitions, portraitCrop, type FramingStage } from '../lib/guided-capture';
import { containFrame } from '../lib/recording-helpers';
import { awaitCaptureSpeech } from '../lib/capture-speech';
import { createRecordingBaseline } from '../lib/recording-baseline';
import { useDeviceLevel } from '../lib/useDeviceLevel';
import { theme } from '../theme';

type Props = {
  movementId?: 'shoulder_flexion' | 'shoulder_external_rotation' | 'shoulder_abduction';
  side?: 'left' | 'right';
  onClose: () => void;
  onRecorded: (uri: string, interrupted?: boolean, times?: RecordingTimes) => void;
};
type Attempt = {
  id: string;
  controller: AbortController;
  completionController: AbortController;
  discarded: boolean;
  interrupted: boolean;
  recording: boolean;
  quiet: boolean;
  cuesCompleted: boolean;
  requestingPermission: boolean;
  preflight: boolean;
  cameraToken?: string;
  baseline?: (duration: number) => void;
  cameraReady?: { token: string; resolve: () => void };
};
type CameraSession = { mode: 'picture' | 'video'; token: string };
const SPEECH_ERROR = '음성 안내를 재생하지 못했어요. 한국어 음성 설정을 확인한 뒤 다시 시도해 주세요.';
const PREFLIGHT_TIMEOUT = '30초 동안 구도를 확인하지 못했어요. 휴대폰 위치와 조명을 확인한 뒤 다시 시도해 주세요.';

/** Shared guide, framing, cancellation and recording flow; each opening starts at the guide. */
export default function GuidedCaptureRecorder({ side = 'right', movementId = 'shoulder_flexion', onClose, onRecorded }: Props) {
  const externalRotation = movementId === 'shoulder_external_rotation';
  const abduction = movementId === 'shoulder_abduction';
  const frontView = externalRotation || abduction;
  const [permission, requestPermission] = useCameraPermissions();
  const [session, setSession] = useState<CameraSession | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const camera = useRef<CameraView>(null);
  const attempt = useRef<Attempt | null>(null);
  const mounted = useRef(true);
  const handlers = useRef({ onClose, onRecorded });
  // Shown from framing onward so the phone can be leveled before recording starts.
  const level = useDeviceLevel(!!session);
  useEffect(() => { handlers.current = { onClose, onRecorded }; }, [onClose, onRecorded]);

  useEffect(() => {
    mounted.current = true;
    const stop = (discard: boolean) => {
      const run = attempt.current;
      if (!run) return;
      run.discarded ||= discard;
      run.interrupted = true;
      run.controller.abort(new Error('촬영 준비가 중단됐어요. 다시 시작해 주세요.'));
      run.completionController.abort();
      void Speech.stop().catch(() => {});
      if (run.recording) {
        try { camera.current?.stopRecording(); } catch { /* recordAsync still owns the result. */ }
      }
    };
    const subscription = AppState.addEventListener('change', state => {
      // iOS permission dialogs briefly deactivate the app without backgrounding it.
      if (state === 'inactive' && attempt.current?.requestingPermission) return;
      if (state !== 'active') stop(false);
    });
    return () => { mounted.current = false; stop(true); subscription.remove(); };
  }, []);

  const stop = (discard: boolean, close: boolean) => {
    const run = attempt.current;
    if (run) {
      run.discarded ||= discard;
      run.interrupted = true;
      run.quiet = true;
      run.controller.abort(new Error('촬영을 중단했어요.'));
      if (discard || close || !run.recording) run.completionController.abort();
      void Speech.stop().catch(() => {});
      if (run.recording) {
        try { camera.current?.stopRecording(); } catch { /* Await native completion below. */ }
      }
    }
    if (close) handlers.current.onClose();
  };

  const begin = async () => {
    if (attempt.current) return;
    const run: Attempt = {
      id: Crypto.randomUUID(), controller: new AbortController(), completionController: new AbortController(), discarded: false,
      interrupted: false, recording: false, quiet: false, cuesCompleted: false, requestingPermission: false, preflight: true,
    };
    attempt.current = run;
    const signal = run.controller.signal;
    const live = () => { assertLive(signal); if (!mounted.current || attempt.current !== run) throw new Error('촬영 준비가 중단됐어요.'); };
    signal.addEventListener('abort', () => {
      if (mounted.current && attempt.current === run && run.preflight) {
        setSession(null);
        if (!run.quiet && !run.discarded) setError(signal.reason instanceof Error ? signal.reason.message : '촬영 준비가 중단됐어요.');
      }
    }, { once: true });
    setBusy(true);
    setError('');
    let framingTimeout: ReturnType<typeof setTimeout> | undefined;
    let voice: string | undefined;

    // Every caller awaits completion. A timeout/error is a failure, never a cue completion.
    const speak = async (text: string, speechSignal = signal) => {
      const speechLive = () => {
        assertLive(speechSignal);
        if (!mounted.current || attempt.current !== run || run.discarded) throw new Error('음성 안내를 중단했어요.');
      };
      speechLive();
      await awaitCaptureSpeech(text, { speak: Speech.speak, signal: speechSignal, voice });
      speechLive();
    };

    const mountCamera = async (mode: CameraSession['mode']) => {
      live();
      const token = `${run.id}:${mode}`;
      run.cameraToken = token;
      const ready = new Promise<void>(resolve => { run.cameraReady = { token, resolve }; });
      setSession({ mode, token });
      await guarded(ready, signal, 10000, '카메라를 준비하지 못했어요. 카메라를 사용하는 다른 앱을 닫고 다시 시도해 주세요.');
      live();
    };

    let requestNumber = 0;
    const inspect = async (stage: FramingStage) => {
      live();
      if (!camera.current || run.recording) throw new Error('촬영 준비 상태를 확인하지 못했어요. 다시 시도해 주세요.');
      const temporary = new Set<string>();
      try {
        // A 9:16 viewport and a center crop use the same visible image region.
        // Lens/sensor FOV equality across photo/video still needs device validation.
        const removeImage = (image: { uri: string }) => FS.deleteAsync(image.uri, { idempotent: true });
        const photo = await guardedResource(
          camera.current.takePictureAsync({ quality: 0.6, skipProcessing: false, exif: false, shutterSound: false }),
          signal, 10000, '준비 사진을 촬영하지 못했어요. 다시 시도해 주세요.', removeImage,
        );
        temporary.add(photo.uri);
        live();
        if (photo.width > photo.height) throw new Error('휴대폰을 세로로 고정한 뒤 다시 시작해 주세요.');
        const resizeContext = ImageManipulator.manipulate(photo.uri);
        const resizing = Promise.resolve().then(() => {
          live();
          resizeContext.resize({ height: 1024 });
          return resizeContext.renderAsync();
        }).finally(() => resizeContext.release());
        const resized = await guardedResource(resizing, signal, 10000,
          '준비 사진을 처리하지 못했어요. 다시 시도해 주세요.', image => image.release());
        // Native resize rounding varies by platform. Crop the actual bitmap,
        // not dimensions inferred from the camera's original photo metadata.
        let cropContext: ReturnType<typeof ImageManipulator.manipulate> | undefined;
        const cropping = Promise.resolve().then(() => {
          live();
          cropContext = ImageManipulator.manipulate(resized);
          cropContext.crop(portraitCrop(resized.width, resized.height));
          return cropContext.renderAsync();
        }).finally(() => {
          // A cancelled guard may finish before native rendering does.
          // Keep the input alive until the actual render has settled.
          cropContext?.release();
          resized.release();
        });
        const rendered = await guardedResource(cropping, signal, 10000,
          '준비 사진을 처리하지 못했어요. 다시 시도해 주세요.', image => image.release());
        const saving = Promise.resolve().then(() => {
          live();
          return rendered.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });
        }).finally(() => rendered.release());
        const jpeg = await guardedResource(saving, signal, 10000,
          '준비 사진을 처리하지 못했어요. 다시 시도해 주세요.', removeImage);
        temporary.add(jpeg.uri);
        live();
        const requestId = `${run.id}:${++requestNumber}`;
        const result = await captureCheck(jpeg.uri, side, stage, requestId, signal);
        live();
        if (result.request_id !== requestId || result.side !== side || result.stage !== stage) {
          throw new Error('구도 검사 응답을 확인하지 못했어요. 다시 시도해 주세요.');
        }
        return result;
      } catch (e) {
        live();
        if (e instanceof ApiError && e.status === 429) return null;
        throw e;
      } finally {
        // Neither originals nor cropped uploads are added to the local video library.
        await Promise.all([...temporary].map(uri => FS.deleteAsync(uri, { idempotent: true })));
      }
    };

    try {
      run.requestingPermission = !permission?.granted;
      const granted = permission?.granted || (await requestPermission()).granted;
      run.requestingPermission = false;
      live();
      if (!granted) throw new Error('촬영하려면 카메라 권한이 필요해요. 휴대폰 설정에서 카메라 사용을 허용해 주세요.');
      await guarded(Speech.stop(), signal, 5000, '이전 음성 안내를 종료하지 못했어요. 다시 시도해 주세요.');
      const voices = await guarded(Speech.getAvailableVoicesAsync(), signal, 5000, '휴대폰의 음성 목록을 불러오지 못했어요. 다시 시도해 주세요.');
      live();
      voice = voices.find(item => /^ko(?:-|_)/i.test(item.language) || item.language === 'ko')?.identifier;
      if (!voice) throw new Error('사용 가능한 한국어 음성이 없어요. 휴대폰의 텍스트 음성 변환 설정에서 한국어 음성을 설치해 주세요.');
      await mountCamera('picture');
      await confirmFraming({ signal, side, inspect, speak, stage: externalRotation ? 'external_rotation' : abduction ? 'front_abduction' : 'comfortable',
        onInspectionStart: () => {
          live();
          framingTimeout = setTimeout(() => {
            run.controller.abort(new Error(PREFLIGHT_TIMEOUT));
            void Speech.stop().catch(() => {});
          }, FRAMING_POLICY.timeoutMs);
        },
      });
      clearTimeout(framingTimeout);
      framingTimeout = undefined;
      live();
      // All photo processing, upload and deletion have finished before remounting.
      await mountCamera('video');
      await speak(externalRotation
        ? '준비됐어요. 검사할 팔꿈치를 옆구리에 붙이고 90도로 굽혀 주세요. 엄지는 위로, 반대 팔은 내려 주세요. 촬영이 시작되면 3초 동안 정지합니다. 통증이 생기면 중단해 주세요.'
        : '준비됐어요. 팔을 편안하게 두세요. 촬영이 시작되면 3초 동안 정지합니다. 통증이 생기면 중단해 주세요.');
      live();
      if (!camera.current) throw new Error('카메라를 준비하지 못했어요. 다시 시도해 주세요.');
      run.preflight = false;
      run.recording = true;
      setRecording(true);
      const startedAt = new Date().toISOString();
      level.startSampling();
      const baseline = createRecordingBaseline({ signal });
      // Camera startup can fail before the cue consumer is attached. Observe
      // that early rejection without changing the promise awaited by the guide.
      void baseline.ready.catch(() => {});
      run.baseline = baseline.reportDuration;
      const recordingResult = camera.current.recordAsync({
        maxDuration: CAPTURE_PROTOCOL.maxRecordingSeconds, progressUpdateInterval: 0.25,
        ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : {}),
      });
      const cues = async () => {
        // Never substitute wall-clock timers for actual written-media duration.
        await (externalRotation ? guideExternalRotationRepetitions : abduction ? guideAbductionRepetitions : guideFlexionRepetitions)({
          signal, speak,
          waitForRecordedBaseline: () => baseline.ready,
        });
        live();
        run.cuesCompleted = true;
        camera.current?.stopRecording();
      };
      // Attach both handlers immediately: native recording can reject before a cue finishes.
      const cueTask = cues().catch(e => {
        if (!signal.aborted) {
          run.interrupted = true;
          run.controller.abort(e);
          if (mounted.current) setError(e instanceof Error ? e.message : SPEECH_ERROR);
          try { camera.current?.stopRecording(); } catch { /* Native promise reports failure. */ }
        }
      });
      let result: { uri: string } | undefined;
      let endedAt = startedAt;
      let wasInterrupted = true;
      let movementSpeechStopped = false;
      let device: DeviceCapture | undefined;
      try {
        result = await recordingResult;
        endedAt = new Date().toISOString();
        // Stopping the completion message cannot turn a finished video into an
        // interrupted movement, or extend its recorded duration.
        wasInterrupted = run.interrupted || !run.cuesCompleted;
      }
      catch (e) { run.controller.abort(e); throw e; }
      finally {
        run.recording = false;
        run.baseline = undefined;
        device = level.stopSampling();
        run.controller.abort(new Error('촬영이 끝났어요.'));
        // Finish stopping movement speech before announcing that recording ended.
        movementSpeechStopped = await guarded(Promise.resolve().then(() => Speech.stop()), new AbortController().signal,
          2000, SPEECH_ERROR).then(() => true, () => false);
        await cueTask;
      }
      if (result?.uri) {
        if (movementSpeechStopped && !run.discarded && mounted.current && !run.completionController.signal.aborted && AppState.currentState === 'active') {
          setRecording(false);
          // The recording has resolved; this separate signal outlives movement
          // cancellation, but exit/background still silences completion speech.
          await speak('촬영이 끝났어요.', run.completionController.signal).catch(() => {});
        }
        if (run.discarded || !mounted.current) await FS.deleteAsync(result.uri, { idempotent: true });
        // Framing passed; the true elbow angle and anatomical facing remain unverified.
        else handlers.current.onRecorded(result.uri, wasInterrupted, { startedAt, endedAt, device, side_view_confirmed: !frontView,
          ...(externalRotation ? { external_rotation_setup_confirmed: false } : {}) });
      } else if (!run.quiet) throw new Error('녹화 파일을 만들지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요.');
    } catch (e) {
      if (mounted.current && !run.discarded && !run.quiet) {
        const reason = signal.aborted ? signal.reason : e;
        setError(reason instanceof Error ? reason.message : '촬영 준비를 완료하지 못했어요. 다시 시도해 주세요.');
      }
    } finally {
      clearTimeout(framingTimeout);
      run.quiet = true;
      run.recording = false;
      run.controller.abort(new Error('촬영 준비가 끝났어요.'));
      run.completionController.abort();
      // A broken native speech engine must not keep the guide's retry locked.
      await guarded(Promise.resolve().then(() => Speech.stop()), new AbortController().signal,
        2000, SPEECH_ERROR).catch(() => {});
      if (attempt.current === run) {
        attempt.current = null;
        if (mounted.current) { setSession(null); setRecording(false); setBusy(false); }
      }
    }
  };

  const frame = containFrame(size.width, size.height, 9, 16);
  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => stop(true, true)}>
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar style="light" />
        {!session ? <>
          <View style={s.header}>
            <Text accessibilityRole="header" style={s.title}>{externalRotation ? '팔 바깥으로 돌리기' : abduction ? '팔 옆으로 들기' : '팔 앞으로 들기'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="촬영 안내 닫기" style={s.iconButton} onPress={() => stop(true, true)}><X size={25} color={theme.camera.text} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={s.guide}>
            <CaptureInstructions movementId={movementId} side={side} appearance="dark" />
            {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
            {permission?.canAskAgain === false && !permission.granted && <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()}><Text style={s.link}>카메라 권한 설정 열기</Text></Pressable>}
          </ScrollView>
          <View style={s.footer}>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} style={[s.button, busy && s.disabled]} onPress={() => void begin()}><Text style={s.buttonText}>촬영 시작</Text></Pressable>
          </View>
        </> : <View style={s.cameraScreen} onLayout={event => setSize(event.nativeEvent.layout)}>
          {frame.width > 0 && <View style={{ width: frame.width, height: frame.height, overflow: 'hidden' }}>
            <CameraView
              key={session.token} ref={camera} style={StyleSheet.absoluteFill}
              facing="back" mirror={false} mode={session.mode} mute zoom={0} animateShutter={false}
              selectedLens={Platform.OS === 'ios' ? 'AVCaptureDeviceTypeBuiltInWideAngleCamera' : undefined}
              ratio="16:9" videoQuality="1080p" videoStabilizationMode="off"
              onCameraReady={() => {
                const ready = attempt.current?.cameraReady;
                if (ready?.token === session.token) { ready.resolve(); if (attempt.current) attempt.current.cameraReady = undefined; }
              }}
              onMountError={() => {
                const run = attempt.current;
                if (!run || run.cameraToken !== session.token) return;
                run.interrupted = true;
                run.controller.abort(new Error('카메라를 시작하지 못했어요. 카메라 권한과 다른 앱의 사용 여부를 확인해 주세요.'));
                run.completionController.abort();
                if (run.recording) { try { camera.current?.stopRecording(); } catch { /* Native completion handles the error. */ } }
              }}
              onRecordingProgress={({ duration }) => {
                const run = attempt.current;
                if (!run?.recording || session.token !== `${run.id}:video`) return;
                if (run.controller.signal.aborted) {
                  // Native recording can start after an earlier stop request
                  // (for example while iOS awaits capture orientation). Retry
                  // stopping on actual progress rather than allowing 59 seconds.
                  run.baseline = undefined;
                  try { camera.current?.stopRecording(); } catch { /* Retry on the next native event. */ }
                  return;
                }
                run.baseline?.(duration);
              }}
            />
            <LevelIndicator tilt={level.tilt} unavailable={level.unavailable} />
          </View>}
          <Pressable accessibilityRole="button" accessibilityLabel="촬영 취소하고 나가기" style={[s.iconButton, s.exit]} onPress={() => stop(true, true)}><X size={26} color={theme.camera.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={recording ? '촬영 중단하고 영상 보관' : '촬영 준비 중단'} style={[s.iconButton, s.stop]} onPress={() => stop(false, false)}><Square size={25} fill={theme.camera.text} color={theme.camera.text} /></Pressable>
        </View>}
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.camera.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.space[12], paddingHorizontal: theme.space[20], paddingVertical: theme.space[10], flexShrink: 0 },
  title: { flex: 1, minWidth: 0, color: theme.camera.text, fontSize: theme.fontSize[22], fontWeight: theme.fontWeight[700] },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.pill },
  guide: { flexGrow: 1, padding: theme.space[24], paddingTop: theme.space[40], gap: theme.space[24] },
  footer: { padding: theme.space[20], flexShrink: 0 },
  button: { backgroundColor: theme.action.primary, borderRadius: theme.radius[16], padding: theme.space[16], alignItems: 'center', minHeight: 54 },
  buttonText: { color: theme.camera.text, fontWeight: theme.fontWeight[700], fontSize: theme.fontSize[17] },
  disabled: { opacity: 0.4 },
  error: { color: theme.feedback.errorOnDark, fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21] },
  link: { color: theme.camera.accent, paddingVertical: theme.space[8] },
  cameraScreen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  exit: { position: 'absolute', top: theme.space[10], right: theme.space[16], backgroundColor: theme.camera.badge },
  stop: { position: 'absolute', bottom: theme.space[20], alignSelf: 'center', backgroundColor: theme.camera.badge },
});
