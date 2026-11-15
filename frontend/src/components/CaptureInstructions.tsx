import { StyleSheet, Text, View } from 'react-native';
import { CAPTURE_PROTOCOL, FLEXION_MAX_REPETITIONS, isExternalRotation, isFrontView, type CaptureReferenceMode } from '../lib/capture-protocol';
import { theme } from '../theme';

type Props = {
  referenceMode?: CaptureReferenceMode;
  movementId?: string;
  side?: 'left' | 'right';
  appearance?: 'light' | 'dark';
  compact?: boolean;
};

/** The three essential precautions; no static body diagram is required. */
export function CaptureInstructions({ movementId, side, appearance = 'light', compact = false }: Props) {
  const front = isFrontView(movementId);
  const dark = appearance === 'dark';
  const colors = {
    text: dark ? theme.camera.text : theme.text.primary,
    secondary: dark ? theme.camera.muted : theme.text.secondary,
    accent: dark ? theme.camera.accent : theme.action.primary,
  };
  const arm = side === 'left' ? '왼팔' : side === 'right' ? '오른팔' : '측정할 팔';
  const items = isExternalRotation(movementId) ? [
    { title: '정면 약 2m · 렌즈는 팔꿈치 높이', body: '전면 카메라를 세로로 수평 고정해요. 머리부터 골반, 양쪽 손목과 이동 경로가 모두 보여야 해요.' },
    { title: `${arm}의 팔꿈치를 90°로 굽혀 옆구리에 붙여요.`, body: '엄지는 위로, 아래팔은 편안한 시작 위치에 두세요. 반대 팔은 곧게 내려요. 옆모습으로 팔꿈치 자세를 직접 확인한 뒤 정면으로 돌아와요.' },
    { title: '몸통을 정면으로 두고 바깥으로 3회', body: '시작 자세에서 3초 멈춘 뒤 손을 바깥으로 돌리고 돌아와요. 팔꿈치 위치를 유지하고, 통증으로 멈췄다면 촬영 뒤 기록해 주세요.' },
  ] : !front ? [
    { title: '휴대폰을 흔들리지 않게 고정해 주세요.', body: '세로 · 기본 배율 1× · 어깨 높이' },
    { title: `옆으로 서서 ${arm}이 카메라 쪽을 향하게 해 주세요.`, body: '귀와 팔 전체, 아래 갈비뼈까지 보이게 해 주세요. 팔을 움직일 공간도 남겨 주세요.' },
    { title: '편안하게 올릴 수 있는 범위만 움직여 주세요.', body: `팔을 편안하게 둔 채 3초 멈춘 뒤, 음성에 맞춰 앞으로 천천히 올리고 내려요. 최대 ${FLEXION_MAX_REPETITIONS}회이며 통증이 생기면 중단해 주세요.` },
  ] : [
    {
      title: '휴대폰을 흔들리지 않게 고정',
      body: '세로 · 기본 1× · 어깨 높이 · 렌즈는 수평',
    },
    {
      title: front ? '카메라를 정면으로 마주 보기' : `옆으로 서기 · ${arm}이 카메라 쪽`,
      body: front ? '머리·양어깨·팔 전체와 올린 손끝까지 화면 안에.' : '귀·아래 갈비뼈·팔 전체와 올린 손끝까지 화면 안에.',
    },
    {
      title: `편안한 범위에서 ${CAPTURE_PROTOCOL.targetRepetitions}회`,
      body: `${CAPTURE_PROTOCOL.baselineSeconds}초 정지 후 음성에 맞춰 ${front ? '옆으로' : '앞으로'} 천천히 올리고 내려요.`,
    },
  ];


  return <View style={[s.container, compact && s.compact]}>
    {items.map(({ title, body }, index) => <View key={title} style={s.row}>
      <Text style={[s.number, { color: colors.accent }]}>{index + 1}</Text>
      <View style={s.content}>
        <Text style={[s.heading, { color: colors.text }]}>{title}</Text>
        <Text style={[s.body, compact && s.compactBody, { color: colors.secondary }]}>{body}</Text>
      </View>
    </View>)}
  </View>;
}

const s = StyleSheet.create({
  container: { gap: theme.space[16] },
  compact: { gap: theme.space[8] },
  row: { flexDirection: 'row', gap: theme.space[12], alignItems: 'flex-start' },
  content: { flex: 1, gap: theme.space[2] },
  number: { width: 18, fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21], fontWeight: theme.fontWeight[700] },
  heading: { fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21], fontWeight: theme.fontWeight[700] },
  body: { fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21] },
  compactBody: { fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[17] },
});
