import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Button, Card, ErrorText, Field, Page, styles } from './ui';
import { useAuth } from '../lib/auth';
import { errorMessage } from '../lib/api';
import { theme } from '../theme';

export function PasswordField({ label, value, onChange, disabled, fresh = false }: {
  label: string; value: string; onChange: (value: string) => void; disabled: boolean; fresh?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return <View style={{ gap: theme.space[4] }}>
    <Field label={label} value={value} onChangeText={onChange} editable={!disabled}
      secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false}
      autoComplete={fresh ? 'new-password' : 'current-password'} />
    <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${visible ? '숨기기' : '표시'}`}
      onPress={() => setVisible(v => !v)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-end' }}>
      <Text style={{ color: theme.action.primary }}>{visible ? '비밀번호 숨기기' : '비밀번호 표시'}</Text>
    </Pressable>
  </View>;
}

export function validateNewPassword(password: string, confirmation: string) {
  const count = Array.from(password).length;
  if (count < 4 || count > 128) throw new Error('비밀번호는 4–128자로 입력해 주세요.');
  if (password !== confirmation) throw new Error('비밀번호 확인이 일치하지 않아요.');
}

export function LoginScreen() {
  const auth = useAuth();
  const [signUp, setSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const emailError = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? '' : '올바른 이메일 주소를 입력해 주세요.';
  const nicknameError = Array.from(nickname.trim()).length >= 1 && Array.from(nickname.trim()).length <= 30 ? '' : '닉네임은 1–30자로 입력해 주세요.';
  const passwordError = Array.from(password).length >= 4 && Array.from(password).length <= 128 ? '' : '비밀번호는 4–128자로 입력해 주세요.';
  const confirmationError = confirmation && password === confirmation ? '' : '비밀번호 확인이 일치하지 않아요.';
  const invalidSignup = !!(emailError || nicknameError || passwordError || confirmationError);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const edit = (field: string, setter: (value: string) => void) => (value: string) => {
    setter(value);
    setTouched(previous => ({ ...previous, [field]: true }));
    setError('');
  };
  const submit = async () => {
    if (lock.current || (signUp && invalidSignup)) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (!email.trim() || !password) throw new Error('이메일과 비밀번호를 입력해 주세요.');
      if (signUp) {
        if (!nickname.trim() || Array.from(nickname.trim()).length > 30) throw new Error('닉네임은 1–30자로 입력해 주세요.');
        validateNewPassword(password, confirmation);
        await auth.register(email.trim().toLowerCase(), password, nickname.trim());
      } else {
        await auth.login(email.trim().toLowerCase(), password);
      }
    } catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  return <Page title={signUp ? '회원가입' : '로그인'} subtitle="나의 영상과 몸 상태를 한 계정에 기록해요.">
    <Card>
      <Field label="이메일" value={email} onChangeText={edit('email', setEmail)} editable={!busy} autoCapitalize="none"
        keyboardType="email-address" autoCorrect={false} autoComplete="email" maxLength={254} />
      {signUp && touched.email && <ErrorText message={emailError} />}
      {signUp && <>
        <Field label="닉네임" value={nickname} onChangeText={edit('nickname', setNickname)} editable={!busy} autoComplete="nickname" autoCapitalize="none" autoCorrect={false} />
        {touched.nickname && <ErrorText message={nicknameError} />}
      </>}
      <PasswordField label="비밀번호" value={password} onChange={edit('password', setPassword)} disabled={busy} fresh={signUp} />
      {signUp && touched.password && <ErrorText message={passwordError} />}
      {signUp && <>
        <PasswordField label="비밀번호 확인" value={confirmation} onChange={edit('confirmation', setConfirmation)} disabled={busy} fresh />
        {touched.confirmation && <ErrorText message={confirmationError} />}
      </>}
      <ErrorText message={error || (Object.keys(touched).length ? '' : auth.error)} />
      <Button title={signUp ? '회원가입' : '로그인'} onPress={() => void submit()} busy={busy} disabled={signUp && invalidSignup} />
      <Button secondary title={signUp ? '로그인' : '회원가입'} disabled={busy}
        onPress={() => { setSignUp(v => !v); setPassword(''); setConfirmation(''); setError(''); setTouched({}); }} />
    </Card>
  </Page>;
}

export function AuthRestoreScreen() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const run = async (action: () => Promise<unknown>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError('');
    try { await action(); }
    catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  return <Page title={auth.status === 'loading' ? '로그인 확인 중' : '서버 연결을 확인해 주세요'}>
    <Card>
      {auth.status === 'loading' ? <ActivityIndicator color={theme.action.primary} /> : <>
        <Text style={styles.text}>로그인을 확인하지 못했어요. 저장된 초안은 보존돼요.</Text>
        <ErrorText message={error || auth.error} />
        <Button title="다시 연결" onPress={() => void run(auth.retryRestore)} busy={busy} />
        <Button title="이 기기에서 로그아웃" secondary onPress={() => void run(auth.logout)} disabled={busy} />
      </>}
    </Card>
  </Page>;
}

