import { ROLE_LABELS, formatINR } from '@erp/shared';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Pressable, View } from 'react-native';
import { Button, Card, Divider, Empty, Row, Screen, T } from '@/components/ui';
import { api, authedUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

export default function StaffProfile() {
  const { user, signOut } = useAuth();
  const slips = useGet<{ id: string; month: string; net: string }[]>(user?.staffId ? '/api/hr/my/payslips' : null);
  const checkIn = async () => {
    try {
      const r = await api<{ alreadyCheckedIn?: boolean }>('/api/attendance/staff/check-in', { method: 'POST', json: {} });
      Alert.alert(r.alreadyCheckedIn ? 'Already checked in' : 'Checked in', r.alreadyCheckedIn ? 'Your attendance for today is recorded.' : 'Have a good day!');
    } catch (e) {
      Alert.alert('Could not check in', (e as Error).message);
    }
  };
  return (
    <Screen>
      <T size={22} weight="700">Profile</T>
      <Card>
        <T weight="700">{user?.name}</T>
        <T muted size={13}>{user?.roles.map((r) => ROLE_LABELS[r]).join(', ')}</T>
        <T muted size={13}>{user?.email}</T>
      </Card>
      {user?.staffId && <Button title="Check in for today" onPress={checkIn} />}
      <Card style={{ paddingVertical: 4 }}>
        {[['Leave and balances', '/staff/my-leave'], ['Approvals', '/staff/approvals']].map(([l, h], i) => (
          <View key={l}>
            {i > 0 && <Divider />}
            <Pressable onPress={() => router.push(h as never)}><Row style={{ paddingVertical: 14, justifyContent: 'space-between' }}><T>{l}</T><T muted>›</T></Row></Pressable>
          </View>
        ))}
      </Card>
      {user?.staffId && (
        <>
          <T weight="700">Payslips</T>
          <Card style={{ paddingVertical: 4 }}>
            {slips.data?.map((s, i) => (
              <View key={s.id}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => WebBrowser.openBrowserAsync(authedUrl(`/api/hr/payslips/${s.id}/pdf`))}>
                  <Row style={{ paddingVertical: 12, justifyContent: 'space-between' }}><T>{s.month}</T><T weight="600">{formatINR(Number(s.net))} <T size={13} style={{ color: C.accentInk }}>PDF</T></T></Row>
                </Pressable>
              </View>
            ))}
            {!slips.data?.length && <Empty text="No payslips yet." />}
          </Card>
        </>
      )}
      <Button variant="danger" title="Sign out" onPress={async () => { await signOut(); router.replace('/login'); }} />
    </Screen>
  );
}
