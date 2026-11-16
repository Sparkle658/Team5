import { Text, View } from 'react-native';
import { theme } from '../theme';
import { assessRom, type RomInput } from '../lib/rom-assessment';
import { useRomProfile } from '../lib/rom-profile';
import { Button, Card, ListRow, Section, StatusNotice, styles } from './ui';

type Props = Omit<RomInput, 'profile'> & {
  compact?: boolean;
  comparisonAngleLabel?: string;
  onEditProfile?: () => void;
};

/** Original peer metrics and thresholds; the summary is the first result card. */
export function RomAssessmentCard({ compact = false, comparisonAngleLabel, onEditProfile, ...input }: Props) {
  const { profile, loaded, error, reload } = useRomProfile();
  if (input.angle == null || !Number.isFinite(input.angle)) return null;
  const result = assessRom({ ...input, profile });
  if (!result) return null;
  if (!loaded) return <StatusNotice title="기본 정보 확인 중" busy />;
  const peer = result.peer;
  const tone = result.urgency !== 'none' || result.level === 'very_low' || result.level === 'low'
    ? theme.coreResult.red : result.level === 'below' ? theme.coreResult.yellow
    : result.level === 'typical' ? theme.coreResult.blue : theme.coreResult.unrated;
  const guidance = result.urgency !== 'none' ? result.urgencyLabel
    : result.level === 'below' ? '무리하지 말고 각도 변화를 지켜보세요.'
    : result.level === 'typical' ? '측정 각도는 또래 일반 범위예요.'
    : '기본 정보를 입력하면 또래 범위와 비교할 수 있어요.';
  const bodyStyle = compact ? [styles.text, { color: tone.color }] : styles.text;
  const mutedStyle = compact ? [styles.muted, { color: tone.color }] : styles.muted;
  const missingProfile = error
    ? <StatusNotice title="기본 정보를 불러오지 못했어요" message={error} tone="error" />
    : <Text style={mutedStyle}>기본 정보 미등록</Text>;
  const care = <View style={{ borderRadius: theme.ui.controlRadius, backgroundColor: tone.backgroundColor, padding: theme.space[12], gap: theme.space[4] }}>
    <Text style={[styles.text, { color: tone.color, fontWeight: theme.fontWeight[600] }]}>{guidance}</Text>
    {!compact && result.urgencyReasons.map(reason => <Text key={reason} style={[styles.muted, { color: tone.color }]}>{reason}</Text>)}
  </View>;
  return <Card title={compact ? '핵심 결과' : '결과 해석'} style={compact ? { backgroundColor: tone.backgroundColor } : undefined}>
    <Text style={bodyStyle}>{comparisonAngleLabel ?? '측정 각도'} {result.angle.toFixed(1)}°</Text>
    {peer ? <View style={{ gap: theme.space[4] }}>
      <Text style={bodyStyle}>{result.levelLabel}</Text>
      <Text style={mutedStyle}>{peer.ageBand} · 일반 범위 {peer.norm.q1.toFixed(0)}–{peer.norm.q3.toFixed(0)}°</Text>
      {!compact && <>
        {!!result.summary && <Text style={styles.muted}>{result.summary}</Text>}
        <Text style={styles.muted}>{input.side === 'left' ? '왼팔' : '오른팔'} 기준 평균 {peer.norm.mean.toFixed(0)}°</Text>
      </>}
    </View> : <>
      {!!result.summary && <Text style={bodyStyle}>{result.summary}</Text>}
      {missingProfile}
      {error
        ? <Button title="다시 불러오기" secondary onPress={() => { void reload(); }} />
        : onEditProfile && <ListRow title="내 정보 입력" onPress={onEditProfile} />}
    </>}
    {care}
    {!compact && <>
      {result.functional && <Text style={styles.muted}>일상생활에 필요한 각도({result.functional.required}°) {result.functional.met ? '이상이에요.' : '보다 낮아 머리 손질·높은 곳 물건 꺼내기 등이 불편할 수 있어요.'}</Text>}
      {result.findings.length > 0
        ? <Section title="함께 확인할 내용">{result.findings.map(item => <View key={item.id} style={{ gap: theme.space[4] }}>
          <Text style={styles.text}>{item.title}</Text><Text style={styles.muted}>{item.detail}</Text>
        </View>)}</Section>
        : <Text style={styles.muted}>기록한 각도와 증상에서 추가로 표시할 항목이 없어요.</Text>}
      {!!result.notes.length && <Section title="해석할 때 참고해 주세요">{result.notes.map(note => <Text key={note} style={styles.muted}>{note}</Text>)}</Section>}
    </>}
  </Card>;
}
