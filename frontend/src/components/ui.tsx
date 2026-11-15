import { theme } from '../theme';
import { type PropsWithChildren } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
export const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[10], alignItems: 'center' }, text: { color: theme.text.primary, fontSize: theme.fontSize[15], lineHeight: theme.lineHeight[23] }, muted: { color: theme.text.secondary, fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20] }, heading: { fontSize: theme.fontSize[19], fontWeight: theme.fontWeight[700], color: theme.text.primary }, label: { fontWeight: theme.fontWeight[600], color: theme.text.primary, marginBottom: theme.space[6], fontSize: theme.fontSize[14] }, input: { borderWidth: 1, borderColor: theme.border.control, borderRadius: theme.radius[12], backgroundColor: theme.surface.card, padding: theme.space[12], fontSize: theme.fontSize[15], color: theme.text.primary, minHeight: 48 }, card: { padding: theme.space[18], backgroundColor: theme.surface.card, borderRadius: theme.radius[20], borderWidth: 1, borderColor: theme.border.divider, gap: theme.space[12] }, error: { color: theme.feedback.error.color, lineHeight: theme.lineHeight[22], fontSize: theme.fontSize[14] }, pill: { borderRadius: theme.radius[20], paddingVertical: theme.space[9], paddingHorizontal: theme.space[14], borderWidth: 1, borderColor: theme.border.control }, activePill: { backgroundColor: theme.action.soft, borderColor: theme.action.primary } });
export function Page({ title, subtitle, children }: PropsWithChildren<{ title: string; subtitle?: string }>) { return <SafeAreaView style={{ flex: 1, backgroundColor: theme.surface.page }} edges={['top', 'right', 'bottom', 'left']}>
<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: theme.space[20], gap: theme.space[18], paddingBottom: theme.space[40] }}>
<View style={{ gap: theme.space[6] }}>
<Text style={{ color: theme.action.primary, fontWeight: theme.fontWeight[700] }}>나의 움직임 기록</Text>
<Text style={{ fontSize: theme.fontSize[27], fontWeight: theme.fontWeight[700], color: theme.text.primary }}>{title}</Text>{subtitle && <Text style={styles.muted}>{subtitle}</Text>}</View>{children}</ScrollView>
</KeyboardAvoidingView>
</SafeAreaView>; }
export function Card({ children, title }: PropsWithChildren<{ title?: string }>) { return <View style={styles.card}>{title && <Text style={styles.heading}>{title}</Text>}{children}</View>; }
export function Button({ title, onPress, disabled = false, secondary = false, busy = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean; busy?: boolean }) { return <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onPress} style={{ minHeight: 48, padding: theme.space[14], borderRadius: theme.radius[14], borderWidth: 1, borderColor: secondary ? theme.border.control : theme.action.primary, backgroundColor: secondary ? theme.action.soft : theme.action.primary, opacity: disabled || busy ? 0.45 : 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: theme.space[8] }}>{busy && <ActivityIndicator color={secondary ? theme.action.primary : theme.action.onPrimary} />}<Text style={{ color: secondary ? theme.action.onSoft : theme.action.onPrimary, fontSize: theme.fontSize[15], fontWeight: theme.fontWeight[700], textAlign: 'center' }}>{title}</Text>
</Pressable>; }
export function Field({ label, ...props }: TextInputProps & { label: string }) { return <View>
<Text style={styles.label}>{label}</Text>
<TextInput accessibilityLabel={label} placeholderTextColor={theme.text.secondary} {...props} style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }, props.style]} />
</View>; }
export function ErrorText({ message }: { message: string }) { return message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null; }
