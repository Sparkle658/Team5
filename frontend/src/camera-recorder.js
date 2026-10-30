import { useEffect, useRef, useState } from 'react'
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { X } from 'lucide-react-native'

const MAX_SECONDS = 30

function formatTime(seconds) {
  return `00:${String(seconds).padStart(2, '0')}`
}

// Full-screen front camera that records a muted video and hands back its uri
export default function CameraRecorder({ visible, onClose, onRecorded }) {
  const cameraRef = useRef(null)
  const cancelledRef = useRef(false)
  const [permission, requestPermission] = useCameraPermissions()
  const [ready, setReady] = useState(false)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) requestPermission()
  }, [visible, permission])

  useEffect(() => {
    if (!visible) setReady(false)
  }, [visible])

  useEffect(() => {
    if (!recording) return
    setElapsed(0)
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [recording])

  const startRecording = async () => {
    cancelledRef.current = false
    setRecording(true)
    try {
      const result = await cameraRef.current.recordAsync({ maxDuration: MAX_SECONDS })
      if (!cancelledRef.current && result?.uri) onRecorded(result.uri)
    } finally {
      setRecording(false)
    }
  }

  const close = () => {
    if (recording) {
      cancelledRef.current = true
      cameraRef.current?.stopRecording()
    }
    onClose()
  }

  const granted = permission?.granted

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={s.screen}>
        {granted && (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="front"
            mode="video"
            mirror
            mute
            onCameraReady={() => setReady(true)}
          />
        )}
        {granted && (
          <View pointerEvents="none" style={s.guideLayer}>
            <View style={s.guide} />
          </View>
        )}
        <SafeAreaView style={s.overlay} pointerEvents="box-none">
          <View style={s.topBar}>
            <Pressable accessibilityLabel="카메라 닫기" onPress={close} style={s.closeButton}>
              <X size={22} color="#ffffff" />
            </Pressable>
            {recording && (
              <View style={s.timer}>
                <View style={s.recDot} />
                <Text style={s.timerText}>{formatTime(elapsed)} / {formatTime(MAX_SECONDS)}</Text>
              </View>
            )}
          </View>

          {!granted && permission && (
            <View style={s.permission}>
              <Text style={s.permissionTitle}>카메라 권한이 필요해요</Text>
              <Text style={s.permissionText}>움직임을 촬영하려면 전면 카메라 사용을 허용해 주세요.</Text>
              <Pressable
                onPress={permission.canAskAgain ? requestPermission : Linking.openSettings}
                style={s.permissionButton}
              >
                <Text style={s.permissionButtonText}>{permission.canAskAgain ? '권한 허용하기' : '설정에서 허용하기'}</Text>
              </Pressable>
            </View>
          )}

          {granted && (
            <View style={s.bottomBar}>
              <Text style={s.caption}>
                {recording ? '동작을 천천히 해 주세요' : '상체가 가이드 안에 들어오도록 맞춰 주세요'}
              </Text>
              <Pressable
                accessibilityLabel={recording ? '촬영 중지' : '촬영 시작'}
                disabled={!ready}
                onPress={recording ? () => cameraRef.current?.stopRecording() : startRecording}
                style={[s.shutter, !ready && { opacity: 0.4 }]}
              >
                <View style={recording ? s.stopIcon : s.recordIcon} />
              </Pressable>
            </View>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  guideLayer: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  guide: { width: 220, height: 340, borderRadius: 110, borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(94,234,212,0.9)' },
  overlay: { flex: 1, justifyContent: 'space-between' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(15,23,42,0.6)' },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.6)', paddingHorizontal: 12, paddingVertical: 6 },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ef4444' },
  timerText: { fontSize: 13, fontWeight: '600', color: '#ffffff' },
  permission: { marginHorizontal: 24, borderRadius: 24, backgroundColor: '#ffffff', padding: 24 },
  permissionTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  permissionText: { marginTop: 8, fontSize: 14, lineHeight: 20, color: '#64748b' },
  permissionButton: { marginTop: 20, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#0d9488' },
  permissionButtonText: { fontSize: 14, fontWeight: '600', color: '#ffffff' },
  bottomBar: { alignItems: 'center', gap: 16, paddingBottom: 24 },
  caption: { overflow: 'hidden', borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.6)', paddingHorizontal: 14, paddingVertical: 6, fontSize: 13, color: '#ccfbf1' },
  shutter: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 38, borderWidth: 4, borderColor: '#ffffff' },
  recordIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#ef4444' },
  stopIcon: { width: 28, height: 28, borderRadius: 6, backgroundColor: '#ef4444' },
})
