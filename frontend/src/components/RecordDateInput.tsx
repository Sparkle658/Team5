import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isRecordDate, recordDateLabel, toRecordDate } from '../lib/record-date';
import { theme } from '../theme';

type Props = { value: string; onChange: (value: string) => void; disabled?: boolean };

/** Calendar-only control. Partial edits reach the draft so an old valid date cannot be saved silently. */
export function RecordDateInput({ value, onChange, disabled = false }: Props) {
  const [expanded, setExpanded] = useState(false);
  const current = toRecordDate(value) || value;
  const valid = isRecordDate(current);
  const fields = current.split('-');
  const changePart = (index: number, input: string) => {
    const next = [fields[0] ?? '', fields[1] ?? '', fields[2] ?? ''];
    const digits = input.replace(/\D/g, '').slice(0, index === 0 ? 4 : 2);
    next[index] = index === 0 || !digits ? digits : digits.padStart(2, '0');
    onChange(next.join('-'));
  };
  return <View style={s.container}>
    <Pressable accessibilityRole="button" accessibilityLabel={`기록 날짜 ${valid ? recordDateLabel(current) : '확인 필요'}, 수정`}
      accessibilityState={{ expanded, disabled }} disabled={disabled}
      onPress={() => setExpanded(open => valid ? !open : true)} style={s.row}>
      <View style={s.summary}>
        <Text style={s.label}>기록 날짜</Text>
        <Text style={s.date}>{valid ? recordDateLabel(current) : '날짜를 확인해 주세요'}</Text>
      </View>
      <Text style={s.action}>{expanded ? '완료' : '수정'}</Text>
    </Pressable>
    {expanded && <>
      <View style={s.fields}>
        {['연도', '월', '일'].map((label, index) => <View key={label} style={[s.field, index === 0 && s.year]}>
          <Text style={s.label}>{label}</Text>
          <TextInput accessibilityLabel={`기록 날짜 ${label}`} editable={!disabled} keyboardType="number-pad"
            value={index > 0 ? (fields[index] ?? '').replace(/^0(?=\d)/, '') : fields[index] ?? ''}
            onChangeText={text => changePart(index, text)} maxLength={index === 0 ? 4 : 2}
            placeholder={index === 0 ? 'YYYY' : index === 1 ? 'MM' : 'DD'}
            placeholderTextColor={theme.text.secondary} style={s.input} selectTextOnFocus />
        </View>)}
      </View>
      {!valid && <Text accessibilityRole="alert" style={s.error}>실제 날짜의 연도·월·일을 입력해 주세요.</Text>}
    </>}
  </View>;
}

const s = StyleSheet.create({
  container: { gap: theme.space[12] },
  row: { minHeight: theme.ui.rowHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[12] },
  summary: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space[8] },
  label: { fontSize: theme.ui.captionSize, color: theme.text.secondary },
  date: { fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], color: theme.text.primary },
  action: { fontSize: theme.ui.captionSize, fontWeight: theme.fontWeight[600], color: theme.action.primary },
  fields: { flexDirection: 'row', gap: theme.space[12] },
  field: { flex: 1, gap: theme.space[8] },
  year: { flex: 1.5 },
  input: { minHeight: theme.ui.controlHeight, borderWidth: 1, borderColor: theme.border.control, borderRadius: theme.ui.controlRadius, paddingHorizontal: theme.space[12], fontSize: theme.ui.bodySize, color: theme.text.primary, backgroundColor: theme.surface.card },
  error: { fontSize: theme.ui.captionSize, lineHeight: theme.lineHeight[22], color: theme.feedback.error.color },
});
