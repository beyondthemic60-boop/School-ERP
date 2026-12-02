import { formatDate } from '@erp/shared';
import { Detail } from '@/components/detail';
import { Badge, Button, Card, Empty, Loading, Row, T } from '@/components/ui';
import { useAction, useGet } from '@/lib/hooks';

interface Req { id: string; kind: string; fromDate: string; toDate: string; reason: string; studentName: string | null; staffName: string | null; leaveType: string | null }

export default function Approvals() {
  const l = useGet<Req[]>('/api/attendance/leave/pending');
  const decide = useAction<{ id: string; decision: string }>('POST', (b) => `/api/attendance/leave/${b.id}/decision`, { invalidate: ['/api/attendance/leave', '/api/dashboard'] });
  return (
    <Detail title="Approvals" onRefresh={l.refetch} refreshing={l.isRefetching}>
      {l.isLoading ? <Loading /> : !l.data?.length ? <Empty text="Nothing waiting for you." /> : l.data.map((r) => (
        <Card key={r.id} style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="700">{r.staffName ?? r.studentName}</T>
            <Badge label={r.kind === 'staff' ? 'Staff leave' : 'Student leave'} tone={r.kind === 'staff' ? 'accent' : 'neutral'} />
          </Row>
          <T muted size={14}>{formatDate(r.fromDate)}{r.toDate !== r.fromDate ? ` – ${formatDate(r.toDate)}` : ''}{r.leaveType ? ` · ${r.leaveType}` : ''}</T>
          <T size={14}>{r.reason}</T>
          <Row>
            <Button small variant="secondary" title="Reject" style={{ flex: 1 }} onPress={() => decide.mutate({ id: r.id, decision: 'rejected' })} />
            <Button small title="Approve" style={{ flex: 1 }} onPress={() => decide.mutate({ id: r.id, decision: 'approved' })} />
          </Row>
        </Card>
      ))}
    </Detail>
  );
}
