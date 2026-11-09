import { StyleSheet, Text, View } from 'react-native';
import { levelState, type Tilt } from '../lib/device-level';
import { theme } from '../theme';

/** Camera-overlay pill: green within ±2° roll, otherwise a plain correction hint. */
export function LevelIndicator({ tilt, unavailable }: { tilt: Tilt | null; unavailable: boolean }) {
  const level = tilt ? levelState(tilt) : null;
  const roll = tilt ? Math.abs(tilt.roll).toFixed(1) : '';
  const text = unavailable ? '수평 센서를 사용할 수 없어요'
    : !level ? '수평 확인 중'
    : level === 'flat' ? '휴대폰을 세로로 세워 주세요'
    : level === 'tilted' ? `기울기 ${roll}° · 수평을 맞춰 주세요`
    : level === 'pitched' ? `수평 ${roll}° · 앞뒤로 기울이지 말고 세워 주세요`
    : `수평 ${roll}° ✓`;
  return <View pointerEvents="none" accessibilityLiveRegion="polite" style={[s.pill, level === 'level' ? s.ok : s.warn]}>
    <Text style={s.text}>{text}</Text>
  </View>;
}

const s = StyleSheet.create({
  pill: { position: 'absolute', top: theme.space[8], alignSelf: 'center', maxWidth: '70%', borderRadius: theme.radius[12], paddingHorizontal: theme.space[10], paddingVertical: theme.space[5] },
  ok: { backgroundColor: theme.action.primary },
  warn: { backgroundColor: theme.camera.badge, borderWidth: 1, borderColor: theme.feedback.errorOnDark },
  text: { color: theme.camera.text, fontSize: theme.fontSize[13], fontWeight: theme.fontWeight[700], textAlign: 'center' },
});
