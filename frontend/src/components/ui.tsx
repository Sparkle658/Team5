import { type PropsWithChildren, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { theme } from '../theme';

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[12], alignItems: 'center' },
  text: { color: theme.text.primary, fontSize: theme.ui.bodySize, lineHeight: theme.lineHeight[24] },
  muted: { color: theme.text.secondary, fontSize: theme.ui.captionSize, lineHeight: theme.lineHeight[22] },
  heading: { fontSize: theme.ui.sectionTitleSize, fontWeight: theme.fontWeight[600], lineHeight: theme.lineHeight[26], color: theme.text.primary },
  label: { fontWeight: theme.fontWeight[600], color: theme.text.primary, marginBottom: theme.space[8], fontSize: theme.ui.captionSize },
  input: { borderWidth: 1, borderColor: theme.border.control, borderRadius: theme.ui.controlRadius, backgroundColor: theme.surface.card, padding: theme.space[12], fontSize: theme.ui.bodySize, color: theme.text.primary, minHeight: theme.ui.controlHeight },
  card: { padding: theme.ui.cardPadding, backgroundColor: theme.surface.card, borderRadius: theme.ui.cardRadius, borderWidth: 1, borderColor: theme.border.divider, gap: theme.space[16] },
  error: { color: theme.feedback.error.color, lineHeight: theme.lineHeight[22], fontSize: theme.ui.captionSize },
  pill: { borderRadius: theme.ui.controlRadius, minHeight: theme.ui.controlHeight, justifyContent: 'center', paddingVertical: theme.space[12], paddingHorizontal: theme.space[16], borderWidth: 1, borderColor: theme.border.control },
  activePill: { backgroundColor: theme.action.soft, borderColor: theme.action.primary },
});

export function Page({ title, subtitle, onBack, children }: PropsWithChildren<{ title: string; subtitle?: string; onBack?: () => void }>) {
  return <SafeAreaView style={s.page} edges={['top', 'right', 'bottom', 'left']}>
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.pageContent}>
        <View style={s.pageHeader}>
          {onBack && <Pressable accessibilityRole="button" accessibilityLabel="뒤로가기" onPress={onBack} style={s.back}>
            <ArrowLeft size={theme.ui.iconSize} color={theme.text.primary} />
          </Pressable>}
          <View style={s.flexContent}>
            <Text accessibilityRole="header" style={s.pageTitle}>{title}</Text>
            {!!subtitle && <Text style={styles.muted}>{subtitle}</Text>}
          </View>
        </View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function Section({ title, description, children }: PropsWithChildren<{ title?: string; description?: string }>) {
  return <View style={s.section}>
    {!!title && <Text accessibilityRole="header" style={styles.heading}>{title}</Text>}
    {!!description && <Text style={styles.muted}>{description}</Text>}
    {children}
  </View>;
}

export function Card({ children, title, style }: PropsWithChildren<{ title?: string; style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>
    {!!title && <Text accessibilityRole="header" style={styles.heading}>{title}</Text>}
    {children}
  </View>;
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  secondary?: boolean;
  busy?: boolean;
};

export function Button({ title, onPress, icon, disabled = false, secondary = false, busy = false }: ButtonProps) {
  const unavailable = disabled || busy;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: unavailable, busy }} disabled={unavailable} onPress={onPress}
    style={({ pressed }) => [s.button, secondary ? s.buttonSecondary : s.buttonPrimary, !secondary && pressed && s.buttonPressed, unavailable && s.disabled]}>
    {busy ? <ActivityIndicator color={secondary ? theme.action.primary : theme.action.onPrimary} /> : icon}
    <Text style={[s.buttonText, secondary && s.buttonSecondaryText]}>{title}</Text>
  </Pressable>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={theme.text.secondary} {...props}
      style={[styles.input, props.multiline && s.multiline, props.style]} />
  </View>;
}

export function ErrorText({ message }: { message: string }) {
  return message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null;
}

type ListRowProps = {
  title: string;
  subtitle?: string;
  value?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
};

export function ListRow({ title, subtitle, value, onPress, disabled = false, leading, trailing }: ListRowProps) {
  const content = <>
    {leading}
    <View style={s.flexContent}>
      <Text style={styles.text}>{title}</Text>
      {!!subtitle && <Text style={styles.muted}>{subtitle}</Text>}
    </View>
    {value != null && <View style={s.rowValue}>
      {typeof value === 'string' || typeof value === 'number' ? <Text style={s.valueText}>{value}</Text> : value}
    </View>}
    {trailing ?? (onPress ? <ChevronRight size={20} color={theme.text.secondary} /> : null)}
  </>;
  if (!onPress) return <View style={s.listRow}>{content}</View>;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.listRow, pressed && s.listPressed, disabled && s.disabled]}>{content}</Pressable>;
}

export function SegmentedControl<T extends string>({ value, options, onChange, disabled = false, label }: {
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  label?: string;
}) {
  return <View style={s.segment} accessibilityLabel={label}>
    {options.map(option => <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label}
      accessibilityState={{ checked: value === option.value, disabled }} disabled={disabled} onPress={() => onChange(option.value)}
      style={[s.segmentItem, value === option.value && s.segmentSelected, disabled && s.disabled]}>
      <Text style={[s.segmentText, value === option.value && s.segmentSelectedText]}>{option.label}</Text>
    </Pressable>)}
  </View>;
}

export function StatusNotice({ title, message, tone = 'info', busy = false }: {
  title: string;
  message?: string;
  tone?: 'info' | 'warning' | 'error';
  busy?: boolean;
}) {
  const colors = tone === 'info' ? { backgroundColor: theme.action.soft, color: theme.text.primary } : theme.feedback[tone];
  return <View accessibilityRole={tone === 'info' ? undefined : 'alert'} accessibilityLiveRegion="polite"
    style={[s.notice, { backgroundColor: colors.backgroundColor }]}>
    <View style={s.noticeHeading}>
      {busy && <ActivityIndicator color={theme.action.primary} />}
      <Text style={[s.noticeTitle, { color: colors.color }]}>{title}</Text>
    </View>
    {!!message && <Text style={[styles.muted, { color: colors.color }]}>{message}</Text>}
  </View>;
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: theme.surface.page },
  pageContent: { padding: theme.ui.screenPadding, gap: theme.ui.sectionGap, paddingBottom: theme.space[40] },
  pageHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.space[12] },
  pageTitle: { fontSize: theme.ui.titleSize, fontWeight: theme.fontWeight[700], color: theme.text.primary },
  back: { minWidth: theme.ui.controlHeight, minHeight: theme.ui.controlHeight, alignItems: 'center', justifyContent: 'center', borderRadius: theme.ui.controlRadius },
  flexContent: { flex: 1, minWidth: 0, gap: theme.space[4] },
  section: { gap: theme.space[12] },
  button: { minHeight: theme.ui.controlHeight, padding: theme.space[14], borderRadius: theme.ui.controlRadius, borderWidth: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: theme.space[8] },
  buttonPrimary: { borderColor: theme.action.primary, backgroundColor: theme.action.primary },
  buttonSecondary: { borderColor: theme.border.control, backgroundColor: theme.action.soft },
  buttonPressed: { borderColor: theme.action.pressed, backgroundColor: theme.action.pressed },
  buttonText: { color: theme.action.onPrimary, fontSize: theme.ui.bodySize, fontWeight: theme.fontWeight[600], textAlign: 'center', flexShrink: 1 },
  buttonSecondaryText: { color: theme.text.primary },
  disabled: { opacity: 0.45 },
  multiline: { minHeight: 104, textAlignVertical: 'top' },
  listRow: { minHeight: theme.ui.rowHeight, paddingVertical: theme.space[12], flexDirection: 'row', alignItems: 'center', gap: theme.space[12], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border.divider },
  listPressed: { backgroundColor: theme.action.soft },
  rowValue: { flexShrink: 1, maxWidth: '45%' },
  valueText: { color: theme.text.secondary, fontSize: theme.ui.captionSize, lineHeight: theme.lineHeight[22], textAlign: 'right' },
  segment: { flexDirection: 'row', padding: theme.space[4], borderRadius: theme.ui.controlRadius, backgroundColor: theme.surface.muted, gap: theme.space[4] },
  segmentItem: { flex: 1, minHeight: theme.ui.controlHeight, paddingHorizontal: theme.space[8], paddingVertical: theme.space[12], alignItems: 'center', justifyContent: 'center', borderRadius: theme.ui.controlRadius, borderWidth: 1, borderColor: 'transparent' },
  segmentSelected: { backgroundColor: theme.surface.card, borderColor: theme.action.primary },
  segmentText: { fontSize: theme.ui.bodySize, color: theme.text.secondary, textAlign: 'center' },
  segmentSelectedText: { fontWeight: theme.fontWeight[600], color: theme.action.primary },
  notice: { padding: theme.space[16], gap: theme.space[8], borderRadius: theme.ui.cardRadius },
  noticeHeading: { flexDirection: 'row', alignItems: 'center', gap: theme.space[8] },
  noticeTitle: { flexShrink: 1, fontSize: theme.ui.captionSize, fontWeight: theme.fontWeight[600], lineHeight: theme.lineHeight[22] },
});
