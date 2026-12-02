'use client';
import { formatDate, formatINR } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Table, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

export default function LibraryPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'issued' | 'books'>('issued');
  const [issue, setIssue] = useState(false);
  const issues = useGet<{ id: string; title: string; accessionNo: string; member: string; issuedOn: string; dueOn: string; overdue: boolean }[]>('/api/ops/library/issues');
  const ret = useAction<{ id: string }, { fine: number; lateDays: number }>('POST', (b) => `/api/ops/library/return/${b.id}`, { invalidate: ['/api/ops/library', '/api/r/books'], success: (r) => (r.fine ? `Returned · ${r.lateDays} days late · fine ${formatINR(r.fine)} added to fees` : 'Returned') });
  const remind = useAction('POST', '/api/ops/library/overdue-reminders', { success: (r: { notified: number }) => `${r.notified} parents reminded` });
  return (
    <>
      <PageHeader title="Library" actions={can('library:create') && <><Button onClick={() => remind.mutate(undefined)}>Remind overdue</Button><Button variant="primary" onClick={() => setIssue(true)}>Issue book</Button></>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'issued', label: 'Issued books' }, { id: 'books', label: 'Catalogue' }]} />
      {tab === 'issued' && (
        <Card pad={false}>
          {issues.isLoading ? <Spinner /> : (
            <Table head={['Book', 'Issued to', 'Issued', 'Due', '']} empty={!issues.data?.length}>
              {issues.data?.map((i) => (
                <tr key={i.id}>
                  <td><div className="font-medium">{i.title}</div><div className="text-xs text-muted">{i.accessionNo}</div></td>
                  <td>{i.member}</td>
                  <td>{formatDate(i.issuedOn)}</td>
                  <td>{formatDate(i.dueOn)} {i.overdue && <Badge tone="bad">Overdue</Badge>}</td>
                  <td className="text-right">{can('library:edit') && <Button size="sm" onClick={() => ret.mutate({ id: i.id })}>Return</Button>}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      {tab === 'books' && <ResourceManager resource="books" />}
      {issue && <IssueModal onClose={() => setIssue(false)} />}
    </>
  );
}

function IssueModal({ onClose }: { onClose: () => void }) {
  const books = useOptions('books');
  const students = useOptions('students');
  const due = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
  const [v, setV] = useState({ bookId: '', studentId: '', dueOn: due });
  const save = useAction('POST', '/api/ops/library/issue', { invalidate: ['/api/ops/library', '/api/r/books'], success: 'Book issued', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Issue book" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!v.bookId || !v.studentId} onClick={() => save.mutate(v)}>Issue</Button></>}>
      <div className="grid gap-4">
        <Field label="Book"><Select value={v.bookId} onChange={(e) => setV({ ...v, bookId: e.target.value })}><option value="">Choose…</option>{books.data?.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></Field>
        <Field label="Student"><Select value={v.studentId} onChange={(e) => setV({ ...v, studentId: e.target.value })}><option value="">Choose…</option>{students.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="Due back" hint="Late returns are fined ₹2 per day"><Input type="date" value={v.dueOn} onChange={(e) => setV({ ...v, dueOn: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
