import { formatDate, formatINR, todayISO } from '@erp/shared';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Badge, Button, Card, Divider, Empty, Header, Loading, Row, Screen, T } from '@/components/ui';
import { api, authedUrl, getSession } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';
import { useQueryClient } from '@tanstack/react-query';

interface Fees {
  lines: { id: string; title: string; amount: string; discount: string; dueDate: string; status: string; balance: number }[];
  totalDue: number;
  payments: { id: string; amount: string; receiptNo: string; paidAt: string; mode: string }[];
}

export default function FeesScreen() {
  const { child, refetch } = useFamily();
  const qc = useQueryClient();
  const f = useGet<Fees>(child ? `/api/family/children/${child.student.id}/fees` : null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const open = f.data?.lines.filter((l) => l.balance > 0 && l.status !== 'waived') ?? [];
  useEffect(() => setSel(new Set(open.map((l) => l.id))), [f.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = open.filter((l) => sel.has(l.id)).reduce((a, l) => a + l.balance, 0);

  const pay = async () => {
    if (!child) return;
    setBusy(true);
    try {
      const order = await api<{ orderId: string }>('/api/fees/orders', { method: 'POST', json: { studentId: child.student.id, studentFeeIds: [...sel] } });
      // Hosted checkout (Razorpay, or the sandbox when no keys are configured) returns to schoolos://payment
      const returnUrl = Linking.createURL('payment');
      const url = authedUrl(`/api/payments/checkout/${order.orderId}?return=${encodeURIComponent(returnUrl)}`);
      const r = await WebBrowser.openAuthSessionAsync(url, returnUrl);
      const status = r.type === 'success' ? new URL(r.url).searchParams.get('status') : 'cancelled';
      if (status === 'success') Alert.alert('Payment received', 'Your receipt is in payment history.');
      else if (status === 'failed') Alert.alert('Payment failed', 'No money was taken. Please try again.');
    } catch (e) {
      Alert.alert('Could not start payment', (e as Error).message);
    } finally {
      setBusy(false);
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/api/family') });
      refetch();
    }
  };

  if (!child) return <Loading />;
  return (
    <Screen bg={C.canvas} footer={total > 0 ? (
      <View style={{ padding: 20, paddingBottom: 24, gap: 8, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line }}>
        <Button title={`Pay ${formatINR(total)}`} loading={busy} onPress={pay} />
        <T muted size={12} style={{ textAlign: 'center' }}>UPI, cards and net banking · receipt by app, SMS and email</T>
      </View>
    ) : undefined}>
      <T size={22} weight="700">Fees</T>
      <T muted style={{ marginTop: -10 }}>{child.student.name} · {child.student.section}</T>
      {f.isLoading ? <Loading /> : (
        <>
          <Card>
            <T muted size={13}>Total due</T>
            <T size={30} weight="700" style={{ marginTop: 4 }}>{formatINR(f.data?.totalDue ?? 0)}</T>
          </Card>
          <Card style={{ paddingVertical: 4 }}>
            {f.data?.lines.map((l, i) => {
              const isOpen = l.balance > 0 && l.status !== 'waived';
              return (
                <View key={l.id}>
                  {i > 0 && <Divider />}
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: sel.has(l.id), disabled: !isOpen }} disabled={!isOpen} onPress={() => { const n = new Set(sel); n.has(l.id) ? n.delete(l.id) : n.add(l.id); setSel(n); }}>
                    <Row style={{ paddingVertical: 12 }}>
                      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: isOpen ? C.accent : C.line, backgroundColor: sel.has(l.id) ? C.accent : C.white, alignItems: 'center', justifyContent: 'center' }}>
                        {(sel.has(l.id) || !isOpen) && <T size={13} style={{ color: isOpen ? C.white : C.ok }}>✓</T>}
                      </View>
                      <View style={{ flex: 1 }}>
                        <T weight={isOpen ? '600' : '400'} muted={!isOpen}>{l.title}</T>
                        <T muted size={12}>{isOpen ? `Due ${formatDate(l.dueDate)}` : l.status === 'waived' ? 'Waived' : 'Paid'}</T>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <T weight="600">{formatINR(isOpen ? l.balance : Number(l.amount) - Number(l.discount))}</T>
                        {isOpen && l.dueDate < todayISO() && <Badge label="Overdue" tone="bad" />}
                      </View>
                    </Row>
                  </Pressable>
                </View>
              );
            })}
            {!f.data?.lines.length && <Empty text="No fees yet." />}
          </Card>
          <T size={16} weight="700">Payment history</T>
          <Card style={{ paddingVertical: 4 }}>
            {f.data?.payments.map((p, i) => (
              <View key={p.id}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => getSession() && WebBrowser.openBrowserAsync(authedUrl(`/api/fees/receipts/${p.id}`))}>
                  <Row style={{ paddingVertical: 12, justifyContent: 'space-between' }}>
                    <View><T weight="600">{formatINR(Number(p.amount))}</T><T muted size={12}>{formatDate(p.paidAt)} · {p.mode.toUpperCase()}</T></View>
                    <T size={13} style={{ color: C.accentInk }}>Receipt</T>
                  </Row>
                </Pressable>
              </View>
            ))}
            {!f.data?.payments.length && <Empty text="No payments yet." />}
          </Card>
        </>
      )}
    </Screen>
  );
}

