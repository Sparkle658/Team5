import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CAPTURE_CHECKLIST, isFrontView, movementCopy, type CaptureReferenceMode } from '../lib/capture-protocol';
import { theme } from '../theme';

type Props = {
  referenceMode?: CaptureReferenceMode;
  movementId?: string;
  appearance?: 'light' | 'dark';
  /** The camera keeps detailed guidance collapsible above its fixed controls. */
  compact?: boolean;
};

/** Shared by the preparation screen and the camera; it makes no detection claim. */
export function CaptureInstructions({ referenceMode = 'none', movementId, appearance = 'light', compact = false }: Props) {
  const front = isFrontView(movementId);
  const copy = movementCopy(movementId);
  const [expanded, setExpanded] = useState(!compact);
  const dark = appearance === 'dark';
  const colors = {
    text: dark ? theme.camera.text : theme.text.primary,
    secondary: dark ? theme.camera.muted : theme.text.secondary,
    accent: dark ? theme.camera.accent : theme.action.primary,
  };
  const section = (title: string, body: string) => <View style={s.section} key={title}>
    <Text style={[s.heading, { color: colors.text }]}>{title}</Text>
    <Text style={[s.body, { color: colors.text }]}>{body}</Text>
  </View>;

  return <View style={s.container}>
    <Text style={[s.heading, { color: colors.text }]}>{copy.sequence}</Text>
    <Text style={[s.body, { color: colors.text }]}>{front ? '후면 기본 카메라 · 세로 · 렌즈는 어깨 높이 · 카메라를 정면으로 마주 봄' : '후면 기본 카메라 · 세로 · 렌즈는 어깨 높이 · 측정할 팔이 카메라 쪽'}</Text>
    <Text style={[s.hint, { color: colors.secondary }]}>
      {front
        ? '정면 촬영: 상완(어깨–팔꿈치)이 화면 수직선에서 옆으로 벌어진 각도(외전각)를 확인해요. 표식은 사용하지 않아요.'
        : referenceMode === 'aruco_pair'
        ? '흉곽 표식 2개 사용: 표식 축의 변화와 팔·머리의 상대 움직임을 관찰해요. 척추·경추 각도는 아니에요.'
        : '표식 없음: 상완(어깨–팔꿈치)이 화면 수직선에 대해 움직인 각도를 확인해요. 몸통 기준 각도·흉추 신전량은 측정하지 않아요.'}
    </Text>
    {compact && <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={s.toggle}>
      <Text style={[s.heading, { color: colors.accent }]}>{expanded ? '상세 촬영 안내 접기' : '상세 촬영 안내·확인 목록 펼치기'}</Text>
    </Pressable>}
    {expanded && <>
      {section('1. 휴대폰 고정', '삼각대 등에 휴대폰을 세로로 고정해요. 바닥부터 렌즈 중심까지의 높이를 내 어깨 높이에 맞추고, 렌즈가 위·아래로 기울지 않게 수평을 맞춰요. 기본 1× 배율을 유지하고 촬영 중 휴대폰을 움직이지 않아요.')}
      {front ? section('2. 정면과 촬영 범위', '약 2m 거리에서 시작해 팔을 옆으로 편하게 들어 본 뒤 거리를 조절해요. 카메라를 정면으로 마주 보고 양어깨가 화면과 나란하게 서요. 머리·양어깨·팔꿈치·손목과 머리 위로 올린 손끝까지 화면 안에 넣고 가장자리에는 5–10% 여백을 남겨요.') : section('2. 측면과 촬영 범위', '약 2m 거리에서 시작해 팔을 편하게 들어 본 뒤 거리를 조절해요. 측정할 팔이 렌즈에 가까운 정측면으로 서요. 귀·어깨·팔꿈치·손목·아래 갈비뼈와 들어 올린 손끝까지 화면 안에 넣고 가장자리에는 5–10% 여백을 남겨요. 골반·다리는 촬영할 필요가 없어요.')}
      {section('3. 자세와 복장', '몸에 맞고 관절 윤곽이 보이는 옷을 입고 머리카락은 귀 뒤로 정리해요. 역광을 피하고 화면에는 한 사람만 들어와요. 평소 자세를 유지하며 억지로 가슴을 펴거나 목을 당기지 않아요. 촬영이 시작되면 휴대폰을 보려고 고개나 몸을 돌리지 않아요.')}
      {section('4. 움직임 순서', `버튼을 누른 뒤 10초 동안 자리를 잡아요. 녹화가 시작되면 팔을 편하게 내리고 3초간 멈춰요. 이어서 "${copy.raise.slice(0, -1)}"와 "${copy.lower.slice(0, -1)}" 음성에 맞춰 팔을 ${front ? '옆으로' : '앞으로'} 천천히 올리고 내리는 동작을 5회 해요. 각 안내 사이에는 2.5초 간격이 있어요. 편안한 범위에서 움직이고 특정 각도까지 억지로 올리지 않아요. 마친 뒤 촬영을 종료해요. 5회는 수행 목표이며 실시간 반복 인식 결과가 아니에요.`)}
      {referenceMode === 'aruco_pair' && !front && <>
        {section('5. 흉곽 표식 2개 붙이기', '제공된 ArUco ID 0·ID 1을 사용해요. 검은 정사각형 한 변 40mm와 바깥 흰 여백을 유지해 인쇄하고, 몸에 맞는 옷의 평평한 면에 들뜨지 않게 고정해요. ID 0은 카메라에 가까운 겨드랑이 아래의 가슴 옆면, ID 1은 같은 쪽 아래 갈비뼈 옆면에 붙여요. 두 표식은 같은 옆면의 위·아래 열에 놓고 어깨나 팔에는 붙이지 않아요.')}
        <Text style={[s.hint, { color: colors.secondary }]}>위 표식은 팔을 편하게 내렸을 때도 보이는 가슴 옆면에 붙여요. 팔 바로 뒤에 숨지 않도록 위치를 조절하고, 아래 표식도 같은 앞뒤 위치의 열에 맞춰요. 처음 3초부터 두 표식 전체가 보이는지 다른 사람에게 확인해 달라고 해요. 표식을 보이려고 팔을 벌리거나 몸을 비틀지 않아요. 표식은 피부·옷 표면의 움직임을 추적하는 기준이며 C7이나 척추뼈 위치가 아니에요.</Text>
      </>}
      <View style={s.section}>
        <Text style={[s.heading, { color: colors.text }]}>촬영·파일 선택 후 확인</Text>
        {CAPTURE_CHECKLIST.filter((_, index) => referenceMode === 'aruco_pair' || index !== 3).map((item, index) => <Text key={item} style={[s.body, { color: colors.text }]}>{index + 1}. {item}</Text>)}
      </View>
      <Text style={[s.hint, { color: colors.secondary }]}>가이드는 정적인 구도 안내예요. 관절·표식 인식이나 촬영 품질 확인은 영상 업로드 후 이루어져요. 저장된 미리보기에서 실제 잘림을 확인해 주세요.</Text>
    </>}
  </View>;
}

const s = StyleSheet.create({
  container: { gap: theme.space[8] },
  section: { gap: theme.space[4] },
  heading: { fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21], fontWeight: theme.fontWeight[700] },
  body: { fontSize: theme.fontSize[14], lineHeight: theme.lineHeight[21] },
  hint: { fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[17] },
  toggle: { minHeight: 44, justifyContent: 'center', paddingVertical: theme.space[8] },
});
