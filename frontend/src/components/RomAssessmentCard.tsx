import { useState } from 'react';
import { Pressable, Text, TextInput, View, type TextStyle } from 'react-native';
import { theme } from '../theme';
import { assessRom, isValidProfile, MIN_BIRTH_YEAR, type RomInput, type RomSex } from '../lib/rom-assessment';
import { useRomProfile } from '../lib/rom-profile';
import { errorMessage } from '../lib/api';

const text: TextStyle = { color: theme.text.secondary, fontSize: theme.fontSize[12], lineHeight: theme.lineHeight[20] };
const strong: TextStyle = { color: theme.text.primary, fontSize: theme.fontSize[14], fontWeight: theme.fontWeight[600] };
const card = { borderRadius: theme.radius[16], borderWidth: 1, borderColor: theme.border.divider, backgroundColor: theme.surface.card, padding: theme.space[16], gap: theme.space[8] };
const urgencyTone = { none: theme.data.pain.low, consult: theme.data.pain.moderate, prompt: theme.data.pain.high };
const MISSING_PROFILE = '촬영 준비 화면에서 출생연도와 성별을 입력하면 또래 일반인과 비교해 드려요.';

/** Birth year and sex on the preparation screen; collapses to one line once saved. */
export function RomProfileInput({ disabled = false }: { disabled?: boolean }) {
  const { profile, loaded, save } = useRomProfile();
  const [editing, setEditing] = useState(false);
  const [year, setYear] = useState('');
  const [sex, setSex] = useState<RomSex | null>(null);
  const [error, setError] = useState('');
  if (!loaded) return null;
  const startEdit = () => { setYear(profile ? String(profile.birthYear) : ''); setSex(profile?.sex ?? null); setError(''); setEditing(true); };
  if (profile && !editing) {
    return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[8] }}>
      <View style={{ flex: 1 }}><Text style={strong}>또래 비교 정보</Text><Text style={text}>{profile.birthYear}년생 · {profile.sex === 'male' ? '남성' : '여성'}</Text></View>
      <Pressable accessibilityRole="button" disabled={disabled} onPress={startEdit} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ ...text, fontWeight: theme.fontWeight[600], opacity: disabled ? 0.4 : 1 }}>수정</Text>
      </Pressable>
    </View>;
  }
  const candidate = { birthYear: Number(year), sex };
  const valid = isValidProfile(candidate);
  const onSave = () => {
    if (!valid) return;
    setError('');
    save({ birthYear: candidate.birthYear, sex: candidate.sex as RomSex }).then(() => setEditing(false)).catch(reason => setError(`저장하지 못했어요. ${errorMessage(reason)}`));
  };
  const chip = (value: RomSex, label: string) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: sex === value, disabled }} disabled={disabled} onPress={() => setSex(value)}
    style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[12], borderWidth: 1, borderColor: sex === value ? theme.border.selected : theme.border.control, backgroundColor: sex === value ? theme.action.soft : theme.surface.card }}>
    <Text style={{ ...strong, color: sex === value ? theme.action.onSoft : theme.text.primary }}>{label}</Text>
  </Pressable>;
  return <View style={{ gap: theme.space[8] }}>
    <Text style={strong}>또래 비교 정보</Text>
    <Text style={text}>측정 각도를 같은 나이대·성별 일반인과 비교할 때 써요. 회원 정보에 저장돼 다른 기기에서도 이어져요.</Text>
    <View style={{ flexDirection: 'row', gap: theme.space[8] }}>
      <TextInput accessibilityLabel="출생연도" editable={!disabled} value={year} onChangeText={value => setYear(value.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="출생연도 (예: 1980)" placeholderTextColor={theme.text.secondary}
        style={{ flex: 1.4, minHeight: 44, borderRadius: theme.radius[12], borderWidth: 1, borderColor: theme.border.control, paddingHorizontal: theme.space[12], color: theme.text.primary, fontSize: theme.fontSize[14] }} />
      {chip('male', '남')}{chip('female', '여')}
    </View>
    {year.length === 4 && !isValidProfile({ birthYear: Number(year), sex: 'male' }) && <Text style={{ ...text, color: theme.feedback.error.color }}>{MIN_BIRTH_YEAR}년부터 올해 사이로 입력해 주세요.</Text>}
    {!!error && <Text style={{ ...text, color: theme.feedback.error.color }}>{error}</Text>}
    <View style={{ flexDirection: 'row', gap: theme.space[8] }}>
      {profile && <Pressable accessibilityRole="button" onPress={() => setEditing(false)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={text}>취소</Text></Pressable>}
      <Pressable accessibilityRole="button" disabled={!valid || disabled} onPress={onSave}
        style={{ flex: 2, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius[12], backgroundColor: theme.action.primary, opacity: valid && !disabled ? 1 : 0.4 }}>
        <Text style={{ ...strong, color: theme.action.onPrimary }}>저장</Text>
      </Pressable>
    </View>
  </View>;
}

type Props = Omit<RomInput, 'profile'> & {
  /** Right after recording: verdict and care box only; details live in the record view. */
  compact?: boolean;
};

/** Peer comparison and care guidance; screening only, never a diagnosis. */
export function RomAssessmentCard({ compact = false, ...input }: Props) {
  const { profile, loaded } = useRomProfile();
  if (!loaded || input.angle == null || !Number.isFinite(input.angle)) return null;
  const header = <Text style={{ ...strong, fontSize: theme.fontSize[16] }}>또래 비교·진료 안내</Text>;
  // Age-independent care signals still show without birth year/sex; only the peer comparison waits.
  const result = assessRom({ ...input, profile });
  if (!result) return null;
  const peer = result.peer;
  const missingProfile = <Text style={text}>{MISSING_PROFILE}</Text>;
  const tone = urgencyTone[result.urgency];
  const careBox = <View style={{ borderRadius: theme.radius[12], backgroundColor: tone.backgroundColor, padding: theme.space[12], gap: theme.space[4] }}>
    <Text style={{ ...strong, color: tone.color }}>{result.urgencyLabel}</Text>
    {!compact && result.urgencyReasons.map(reason => <Text key={reason} style={{ ...text, color: tone.color }}>· {reason}</Text>)}
  </View>;
  if (compact) {
    return <View style={card}>
      {header}
      <Text style={strong}>{result.angle.toFixed(0)}°{result.level === 'unrated' ? '' : ` · ${result.levelLabel}`}</Text>
      {careBox}
      {!peer && missingProfile}
      <Text style={text}>자세한 {peer ? '비교와 ' : ''}이유는 기록을 저장한 뒤 내 기록에서 볼 수 있어요.</Text>
    </View>;
  }
  return <View style={card}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      {header}
      {profile && <Text style={text}>{profile.birthYear}년생 · {profile.sex === 'male' ? '남' : '여'}</Text>}
    </View>

    <View style={{ gap: theme.space[4] }}>
      <Text style={strong}>{result.angle.toFixed(0)}°{result.level === 'unrated' ? '' : ` · ${result.levelLabel}`}</Text>
      {!!result.summary && <Text style={text}>{result.summary}</Text>}
      {peer
        ? <Text style={text}>또래 기준({peer.ageBand}, {input.side === 'left' ? '왼쪽' : '오른쪽'}): 평균 {peer.norm.mean.toFixed(0)}° · 일반 범위 {peer.norm.q1.toFixed(0)}–{peer.norm.q3.toFixed(0)}°</Text>
        : missingProfile}
      <Text style={text}>일상생활에 필요한 각도({result.functional.required}°) {result.functional.met ? '이상이에요.' : '보다 낮아 머리 손질·높은 곳 물건 꺼내기 등이 불편할 수 있어요.'}</Text>
    </View>

    {careBox}

    {result.findings.length > 0
      ? <View style={{ gap: theme.space[8] }}>
        <Text style={strong}>의심해 볼 수 있는 원인</Text>
        {result.findings.map(item => <View key={item.id} style={{ gap: theme.space[4] }}>
          <Text style={{ ...strong, fontSize: theme.fontSize[13] }}>{item.title}</Text>
          <Text style={text}>{item.detail}</Text>
          <Text style={{ ...text, fontSize: theme.fontSize[11] }}>근거: {item.evidence}</Text>
        </View>)}
      </View>
      : <Text style={text}>기록한 각도와 증상에서 특정 질환을 의심할 만한 양상은 보이지 않았어요.</Text>}

    {result.notes.map(note => <Text key={note} style={text}>· {note}</Text>)}
    <Text style={{ ...text, fontSize: theme.fontSize[11] }}>{peer ? '' : '또래 비교 '}기준: Gill 외 2020(호주 성인 2,404명, 경사계로 잰 능동 각도). 앱은 영상으로 추정한 각도라 측정 방식이 달라 참고용이며, 진단을 대신하지 않아요.</Text>
  </View>;
}
