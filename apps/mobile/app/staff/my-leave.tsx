import { formatDate, todayISO } from '@erp/shared';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Choice } from '@/components/choice';
import { Detail } from '@/components/detail';
import { Badge, Button, Card, Divider, Empty, Input, Row, T } from '@/components/ui';
import { useAction, useGet } from '@/lib/hooks';

export default function StaffLeave() {
  const mine = useGet<{ requests: { id: string; fromDate: string; toDate: string; reason: string; status: string; type: string | null }[]; balance: { leaveTypeId: string; name: string; quota: number; used: number; left: number }[] }>('/api/hr/my/leave');
  const [v, setV] = useState({ leaveTypeId: '', fromDate: todayISO(), toDate: todayISO(), reason: '' });
  const apply = useAction('POST', '/api/r/leaveRequests', {
    invalidate: ['/api/hr/my/leave'],
    onSuccess: () => {
      setV({ ...v, reason: '' });
      Alert.alert('Request sent', 'You will be notified when it is decided.');
    },
  });
  const valid = v.leaveTypeId && /^\d{4}-\d{2}-\d{2}$/.test(v.fromDate) && /^\d{4}-\d{2}-\d{2}$/.test(v.toDate) && v.toDate >= v.fromDate && v.reason.trim().length > 2;
  return (
    <Detail title="Leave" onRefresh={mine.refetch} refreshing={mine.isRefetching}>
      <Row style={{ flexWrap: 'wrap' }}>
        {mine.data?.balance.map((b) => (
          <Card key={b.leaveTypeId} style={{ flexGrow: 1, minWidth: 100 }}>
            <T muted size={12}>{b.name}</T>
            <T size={20} weight="700">{b.left}</T>
            <T muted size={12}>of {b.quota} left</T>
          </Card>
        ))}
      </Row>
      <Card style={{ gap: 12 }}>
        <T weight="700">Apply for leave</T>
        <Choice options={(mine.data?.balance ?? []).map((b) => ({ id: b.leaveTypeId, label: b.name }))} value={v.leaveTypeId} onChange={(leaveTypeId) => setV({ ...v, leaveTypeId })} />
        <Row><View style={{ flex: 1 }}><Input label="From" value={v.fromDate} onChangeText={(fromDate) => setV({ ...v, fromDate })} /></View><View style={{ flex: 1 }}><Input label="To" value={v.toDate} onChangeText={(toDate) => setV({ ...v, toDate })} /></View></Row>
        <Input label="Reason" multiline value={v.reason} onChangeText={(reason) => setV({ ...v, reason })} />
        <Button title="Send request" disabled={!valid} loading={apply.isPending} onPress={() => apply.mutate({ kind: 'staff', ...v })} />
      </Card>
      <T weight="700">My requests</T>
      <Card style={{ paddingVertical: 4 }}>
        {mine.data?.requests.map((r, i) => (
          <View key={r.id}>
            {i > 0 && <Divider />}
            <Row style={{ paddingVertical: 12, justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}><T weight="600">{formatDate(r.fromDate)}{r.toDate !== r.fromDate ? ` – ${formatDate(r.toDate)}` : ''}</T><T muted size={13} numberOfLines={1}>{r.type ? `${r.type} · ` : ''}{r.reason}</T></View>
              <Badge label={r.status} tone={r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'bad' : 'warn'} />
            </Row>
          </View>
        ))}
        {!mine.data?.requests.length && <Empty text="No requests yet." />}
      </Card>
    </Detail>
  );
}
