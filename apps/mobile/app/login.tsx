import type { AuthTokens } from '@erp/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { Button, Input, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { C } from '@/lib/theme';

export default function Login() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<'family' | 'staff'>('family');
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!seconds) return;
    const t = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const requestOtp = () =>
    run(async () => {
      const r = await api<{ devCode?: string }>('/api/auth/otp/request', { method: 'POST', json: { phone: phone.replace(/\s/g, '') } });
      setSent(true);
      setSeconds(30);
      setDevCode(r.devCode ?? null);
    });
  const verify = () =>
    run(async () => {
      const t = await api<AuthTokens>('/api/auth/otp/verify', { method: 'POST', json: { phone: phone.replace(/\s/g, ''), code } });
      await signIn(t);
      router.replace('/');
    });
  const staffLogin = () =>
    run(async () => {
      const t = await api<AuthTokens>('/api/auth/login', { method: 'POST', json: { email: email.trim().toLowerCase(), password } });
      await signIn(t);
      router.replace('/');
    });

  return (
    <Screen bg={C.white}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ gap: 28, paddingTop: 40 }}>
        <View style={{ alignItems: 'center', gap: 12 }}>
          <View style={{ width: 72, height: 72, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
            <T size={30} weight="700" style={{ color: C.white }}>S</T>
          </View>
          <T size={22} weight="700">SchoolOS</T>
          <T muted>Sign in to your school</T>
        </View>
        <View style={{ flexDirection: 'row', backgroundColor: '#F1F3F6', borderRadius: 10, padding: 4 }}>
          {(['family', 'staff'] as const).map((m) => (
            <Pressable key={m} accessibilityRole="tab" accessibilityState={{ selected: mode === m }} onPress={() => { setMode(m); setError(''); }} style={{ flex: 1, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === m ? C.white : 'transparent' }}>
              <T weight={mode === m ? '600' : '400'} muted={mode !== m}>{m === 'family' ? 'Parent / Student' : 'Staff'}</T>
            </Pressable>
          ))}
        </View>

        {mode === 'family' ? (
          <View style={{ gap: 16 }}>
            <View style={{ gap: 8 }}>
              <T size={14} weight="500">Mobile number</T>
              <Row>
                <View style={{ height: 52, paddingHorizontal: 14, borderWidth: 1, borderColor: C.field, borderRadius: 10, justifyContent: 'center' }}><T>+91</T></View>
                <Input containerStyle={{ flex: 1 }} keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" value={phone} onChangeText={setPhone} editable={!sent} />
              </Row>
            </View>
            {sent && (
              <>
                <Input autoFocus label="Enter the 6-digit OTP" keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} value={code} onChangeText={setCode} style={{ letterSpacing: 8, fontSize: 22, textAlign: 'center' }} />
                <Row style={{ justifyContent: 'space-between' }}>
                  <Pressable onPress={() => { setSent(false); setCode(''); }}><T size={13} style={{ color: C.accentInk }}>Change number</T></Pressable>
                  {seconds ? <T muted size={13}>Resend OTP in 0:{String(seconds).padStart(2, '0')}</T> : <Pressable onPress={requestOtp}><T size={13} style={{ color: C.accentInk }}>Resend OTP</T></Pressable>}
                </Row>
                {devCode && <T muted size={12}>Development code: {devCode}</T>}
              </>
            )}
            {!!error && <T size={13} style={{ color: C.bad }}>{error}</T>}
            <Button title={sent ? 'Verify and continue' : 'Send OTP'} loading={busy} disabled={sent ? code.length !== 6 : phone.replace(/\D/g, '').length < 10} onPress={sent ? verify : requestOtp} />
          </View>
        ) : (
          <View style={{ gap: 16 }}>
            <Input label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} />
            <Input label="Password" secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} />
            {!!error && <T size={13} style={{ color: C.bad }}>{error}</T>}
            <Button title="Sign in" loading={busy} disabled={!email || password.length < 6} onPress={staffLogin} />
            <Pressable onPress={() => { setEmail(''); setSent(false); setMode('family'); }}><T size={13} style={{ color: C.accentInk, textAlign: 'center' }}>Use mobile number and OTP instead</T></Pressable>
          </View>
        )}
        <T muted size={13} style={{ textAlign: 'center' }}>By continuing you agree to the school&apos;s privacy policy.</T>
      </KeyboardAvoidingView>
    </Screen>
  );
}
