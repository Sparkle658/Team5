import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft } from 'lucide-react-native';
import { Button, Card, ErrorText, Field, ListRow, styles } from './ui';
import { PasswordField, validateNewPassword } from './AuthScreens';
import { PeerProfileFields, profileFromFields } from './PeerProfileFields';
import { useAuth } from '../lib/auth';
import { useRomProfile } from '../lib/rom-profile';
import type { RomSex } from '../lib/rom-assessment';
import { errorMessage } from '../lib/api';
import { theme } from '../theme';
import { CompletionNotificationSettings } from '../lib/notifications';

const titles = {
  menu: '설정',
  profile: '기본 정보',
  nickname: '닉네임 수정',
  password: '비밀번호 변경',
  logout: '로그아웃',
  withdraw: '회원탈퇴',
} as const;
type AccountPage = keyof typeof titles;
const menuPages: Exclude<AccountPage, 'menu'>[] = ['profile', 'nickname', 'password', 'logout', 'withdraw'];
type FormProps = {
  busy: boolean;
  run: (action: () => Promise<void>, success?: string) => Promise<void>;
  clearFeedback: () => void;
};

// Keep the existing account modal entry; mount only the selected page so form
// values (especially passwords) are discarded when returning to the menu.
export function AccountScreen({ onBack, initialPage = 'menu' }: { onBack: () => void; initialPage?: 'menu' | 'profile' }) {
  const [page, setPage] = useState<AccountPage>(initialPage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clearFeedback = () => { setError(''); setMessage(''); };
  const navigate = (next: AccountPage) => {
    if (lock.current) return;
    clearFeedback(); setPage(next);
  };
  const goBack = () => {
    if (lock.current) return;
    if (page === 'menu' || (initialPage === 'profile' && page === 'profile')) onBack();
    else navigate('menu');
  };
  const run: FormProps['run'] = async (action, success = '') => {
    if (lock.current || !mounted.current) return;
    lock.current = true; setBusy(true); clearFeedback();
    try { await action(); if (mounted.current) setMessage(success); }
    catch (reason) { if (mounted.current) setError(errorMessage(reason)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  const formProps = { busy, run, clearFeedback };
  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={goBack}>
    {/* Native modals have a separate view hierarchy. Measure their own safe
        area so the first presentation receives inset changes from iOS. */}
    <SafeAreaProvider>
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={page === 'menu' || initialPage === 'profile' ? '설정 닫기' : '설정으로 돌아가기'}
            disabled={busy} onPress={goBack} style={[s.back, busy && s.disabled]}>
            <ArrowLeft size={22} color={theme.text.primary} />
          </Pressable>
          <Text accessibilityRole="header" style={s.title}>{titles[page]}</Text>
          <View style={s.headerSpacer} />
        </View>
        <ScrollView key={page} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
          <ErrorText message={error} />
          {!!message && <Text accessibilityLiveRegion="polite" style={styles.text}>{message}</Text>}
          {page === 'menu' && <View style={s.menu}>
            {menuPages.map(target => <ListRow key={target} title={titles[target]} onPress={() => navigate(target)} />)}
          </View>}
          {page === 'menu' && <CompletionNotificationSettings />}
          {page === 'profile' && <BasicProfilePage {...formProps} />}
          {page === 'nickname' && <NicknamePage {...formProps} />}
          {page === 'password' && <PasswordPage {...formProps} />}
          {page === 'logout' && <LogoutPage {...formProps} />}
          {page === 'withdraw' && <WithdrawalPage {...formProps} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

function BasicProfilePage({ busy, run, clearFeedback }: FormProps) {
  const { profile, loaded, error, save, reload } = useRomProfile();
  const [year, setYear] = useState('');
  const [sex, setSex] = useState<RomSex | null>(null);
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (!edited && loaded) { setYear(profile ? String(profile.birthYear) : ''); setSex(profile?.sex ?? null); }
  }, [profile, loaded, edited]);
  const candidate = profileFromFields(year, sex);
  const unchanged = !!candidate && candidate.birthYear === profile?.birthYear && candidate.sex === profile?.sex;
  if (!loaded) return <Card><ActivityIndicator color={theme.action.primary} /><Text style={styles.muted}>기본 정보 불러오는 중</Text></Card>;
  return <>
    <Card>
      {!!error && <><ErrorText message="기본 정보를 불러오지 못했어요." /><Button secondary title="다시 불러오기" disabled={busy} onPress={() => void reload()} /></>}
      <PeerProfileFields year={year} sex={sex} disabled={busy}
        onYearChange={value => { setYear(value); setEdited(true); clearFeedback(); }}
        onSexChange={value => { setSex(value); setEdited(true); clearFeedback(); }} />
    </Card>
    <Button title="저장" busy={busy} disabled={!candidate || unchanged}
      onPress={() => { if (candidate) void run(() => save(candidate), '기본 정보를 저장했어요.'); }} />
  </>;
}

function NicknamePage({ busy, run, clearFeedback }: FormProps) {
  const auth = useAuth();
  const [nickname, setNickname] = useState(auth.user?.nickname ?? '');
  const [edited, setEdited] = useState(false);
  const valid = Array.from(nickname.trim()).length >= 1 && Array.from(nickname.trim()).length <= 30;
  return <Card>
    <View><Text style={styles.label}>이메일</Text><Text style={styles.text}>{auth.user?.email}</Text></View>
    <Field label="닉네임" value={nickname} editable={!busy} autoCapitalize="none" autoCorrect={false}
      onChangeText={value => { setNickname(value); setEdited(true); clearFeedback(); }} />
    {edited && !valid && <ErrorText message="닉네임은 1–30자로 입력해 주세요." />}
    <Button title="저장" busy={busy} disabled={!valid || nickname.trim() === auth.user?.nickname}
      onPress={() => void run(() => auth.updateNickname(nickname.trim()), '닉네임을 저장했어요.')} />
  </Card>;
}

function PasswordPage({ busy, run, clearFeedback }: FormProps) {
  const auth = useAuth();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [edited, setEdited] = useState<Record<string, boolean>>({});
  const passwordValid = Array.from(password).length >= 4 && Array.from(password).length <= 128;
  const confirmationValid = !!confirmation && confirmation === password;
  const edit = (field: string, setter: (value: string) => void) => (value: string) => {
    setter(value); setEdited(previous => ({ ...previous, [field]: true })); clearFeedback();
  };
  return <Card>
    <PasswordField label="현재 비밀번호" value={current} onChange={edit('current', setCurrent)} disabled={busy} />
    <PasswordField label="새 비밀번호" value={password} onChange={edit('password', setPassword)} disabled={busy} fresh />
    {edited.password && !passwordValid && <ErrorText message="비밀번호는 4–128자로 입력해 주세요." />}
    <PasswordField label="새 비밀번호 확인" value={confirmation} onChange={edit('confirmation', setConfirmation)} disabled={busy} fresh />
    {edited.confirmation && !confirmationValid && <ErrorText message="비밀번호 확인이 일치하지 않아요." />}
    <Text style={styles.muted}>변경하면 모든 기기에서 로그아웃돼요. 새 비밀번호로 다시 로그인해 주세요.</Text>
    <Button title="비밀번호 변경" busy={busy} disabled={!current || !passwordValid || !confirmationValid}
      onPress={() => void run(async () => {
        validateNewPassword(password, confirmation);
        await auth.changePassword(current, password);
      })} />
  </Card>;
}

function LogoutPage({ busy, run }: FormProps) {
  const auth = useAuth();
  return <Card>
    <Text style={styles.heading}>로그아웃할까요?</Text>
    <Text style={styles.text}>작성 중인 초안은 이 기기에 보관돼요. 같은 계정으로 다시 로그인하면 이어서 작성할 수 있어요.</Text>
    <Button title="로그아웃" busy={busy} onPress={() => void run(auth.logout)} />
  </Card>;
}

function WithdrawalPage({ busy, run, clearFeedback }: FormProps) {
  const auth = useAuth();
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const confirming = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const confirmWithdrawal = () => {
    if (busy || confirming.current || !password || !accepted) return;
    confirming.current = true;
    Alert.alert('회원탈퇴', '계정을 삭제하고 영상·기록은 가명 연구 자료로 보존합니다. 탈퇴하시겠어요?', [
      { text: '취소', style: 'cancel', onPress: () => { confirming.current = false; } },
      { text: '회원탈퇴', style: 'destructive', onPress: () => {
        confirming.current = false;
        if (mounted.current) void run(() => auth.withdraw(password));
      } },
    ], { cancelable: true, onDismiss: () => { confirming.current = false; } });
  };
  return <View style={s.withdrawal}>
    <Text style={styles.heading}>{auth.user?.nickname}님, 정말 탈퇴하시겠어요?</Text>
    <Card>
      <Text style={styles.text}>계정은 삭제되고 모든 기기에서 로그아웃돼요. 다시 가입해도 이전 기록은 복원되지 않아요.</Text>
      <Text style={styles.text}>영상·분석·증상·메모는 가명 연구 자료로 보존돼요. 영상에 얼굴이 포함될 수 있어 완전한 익명 자료는 아니에요.</Text>
    </Card>
    <PasswordField label="탈퇴 확인 비밀번호" value={password} disabled={busy}
      onChange={value => { setPassword(value); clearFeedback(); }} />
    <Pressable disabled={busy} accessibilityRole="checkbox" accessibilityLabel="가명 연구 자료 보존 내용을 확인했어요."
      accessibilityState={{ checked: accepted, disabled: busy }}
      onPress={() => setAccepted(value => !value)} style={s.checkRow}>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.text}>{accepted ? '☑' : '□'}</Text>
      <Text style={[styles.text, s.fill]}>가명 연구 자료 보존 내용을 확인했어요.</Text>
    </Pressable>
    <View style={s.bottomAction}>
      <Button title="회원탈퇴" secondary busy={busy} disabled={!password || !accepted} onPress={confirmWithdrawal} />
    </View>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.surface.page },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.space[8], paddingHorizontal: theme.space[12],
    paddingVertical: theme.space[8], backgroundColor: theme.surface.card, borderBottomWidth: 1, borderBottomColor: theme.border.divider },
  back: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  headerSpacer: { width: 44 },
  title: { flex: 1, textAlign: 'center', fontSize: theme.fontSize[24], fontWeight: theme.fontWeight[700], color: theme.text.primary },
  content: { flexGrow: 1, padding: theme.space[20], gap: theme.space[24], paddingBottom: theme.space[28] },
  menu: { backgroundColor: theme.surface.card, borderRadius: theme.radius[16], paddingHorizontal: theme.space[16], borderWidth: 1, borderColor: theme.border.divider, overflow: 'hidden' },
  disabled: { opacity: 0.45 },
  withdrawal: { flexGrow: 1, gap: theme.space[18] },
  checkRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: theme.space[10] },
  bottomAction: { marginTop: 'auto', paddingTop: theme.space[24] },
});
