import { formatDate, todayISO } from '@erp/shared';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Detail } from '@/components/detail';
import { Badge, Button, Card, Divider, Empty, Input, Row, T } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { useAction, useGet } from '@/lib/hooks';

export default function LeaveScreen() {
  const { child } = useFamily();
  const list = useGet<{ id: string; studentId: string; fromDate: string; toDate: string; reason: string; status: string }[]>('/api/family/leave');
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [reason, setReason] = useState('');
  const apply = useAction('POST', '/api/family/leave', {
    invalidate: ['/api/family/leave'],
    onSuccess: () => {
      setReason('');
      Alert.alert('Sent', 'The class teacher will review your request.');
    },
  });
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && to >= from && reason.trim().length >= 3;
  return (
    <Detail title="Leave" subtitle={child?.student.name}>
      <Card style={{ gap: 12 }}>
        <T weight="700">Apply for leave</T>
        <Row><View style={{ flex: 1 }}><Input label="From (YYYY-MM-DD)" value={from} onChangeText={setFrom} /></View><View style={{ flex: 1 }}><Input label="To" value={to} onChangeText={setTo} /></View></Row>
        <Input label="Reason" multiline value={reason} onChangeText={setReason} placeholder="e.g. Family function in Mysuru" />
        <Button title="Send to class teacher" disabled={!valid || !child} loading={apply.isPending} onPress={() => apply.mutate({ studentId: child!.student.id, fromDate: from, toDate: to, reason: reason.trim() })} />
      </Card>
      <T weight="700">Previous requests</T>
      <Card style={{ paddingVertical: 4 }}>
        {list.data?.filter((l) => l.studentId === child?.student.id).map((l, i) => (
          <View key={l.id}>
            {i > 0 && <Divider />}
            <Row style={{ justifyContent: 'space-between', paddingVertical: 12 }}>
              <View style={{ flex: 1 }}><T weight="600">{formatDate(l.fromDate)}{l.toDate !== l.fromDate ? ` – ${formatDate(l.toDate)}` : ''}</T><T muted size={13} numberOfLines={1}>{l.reason}</T></View>
              <Badge label={l.status} tone={l.status === 'approved' ? 'ok' : l.status === 'rejected' ? 'bad' : 'warn'} />
            </Row>
          </View>
        ))}
        {!list.data?.some((l) => l.studentId === child?.student.id) && <Empty text="No leave requests." />}
      </Card>
    </Detail>
  );
}
