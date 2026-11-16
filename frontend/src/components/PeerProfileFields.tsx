import { useState } from 'react';
import { Text, View } from 'react-native';
import { isValidProfile, MIN_BIRTH_YEAR, type RomProfile, type RomSex } from '../lib/rom-assessment';
import { theme } from '../theme';
import { ErrorText, Field, SegmentedControl, styles } from './ui';

export function profileFromFields(year: string, sex: RomSex | null): RomProfile | null {
  const profile = { birthYear: Number(year), sex };
  return /^\d{4}$/.test(year) && isValidProfile(profile) ? profile : null;
}

/** The same basic-information fields are used during signup and in account settings. */
export function PeerProfileFields({ year, sex, onYearChange, onSexChange, disabled = false }: {
  year: string;
  sex: RomSex | null;
  onYearChange: (value: string) => void;
  onSexChange: (value: RomSex) => void;
  disabled?: boolean;
}) {
  const [yearTouched, setYearTouched] = useState(false);
  const validYear = /^\d{4}$/.test(year) && isValidProfile({ birthYear: Number(year), sex: 'male' });
  return <View style={{ gap: theme.space[16] }}>
    <View>
      <Field label="출생연도" value={year} editable={!disabled} keyboardType="number-pad"
        placeholder="예: 1980" maxLength={4} autoCorrect={false}
        onChangeText={value => onYearChange(value.replace(/\D/g, '').slice(0, 4))}
        onBlur={() => setYearTouched(true)} />
      {yearTouched && !validYear && <ErrorText message={`${MIN_BIRTH_YEAR}년부터 올해 사이로 입력해 주세요.`} />}
    </View>
    <View>
      <Text style={styles.label}>성별</Text>
      <SegmentedControl<RomSex> label="성별" value={sex} disabled={disabled}
        options={[{ value: 'male', label: '남성' }, { value: 'female', label: '여성' }]}
        onChange={onSexChange} />
    </View>
  </View>;
}
