'use client';
import { formatDate, todayISO } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Table, Tabs, Textarea } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

interface Hw { id: string; title: string; dueDate: string; section: string; subject: string; students: number; submitted: number; toReview: number }

export default function AcademicsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'homework' | 'syllabus' | 'plans' | 'materials'>('homework');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const hw = useGet<Hw[]>('/api/academics/homework');
  const syl = useGet<{ sectionId: string; section: string; subject: string; total: number; done: number; percent: number }[]>(tab === 'syllabus' ? '/api/academics/syllabus' : null);
  return (
    <>
      <PageHeader title="Homework and lessons" actions={can('academics:create') && <Button variant="primary" onClick={() => setAdding(true)}>+ Post homework</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'homework', label: 'Homework' }, { id: 'syllabus', label: 'Syllabus progress' }, { id: 'plans', label: 'Lesson plans' }, { id: 'materials', label: 'Study material' }]} />
      {tab === 'homework' && (
        <Card pad={false}>
          {hw.isLoading ? <Spinner /> : (
            <Table head={['Homework', 'Class', 'Subject', 'Due', 'Submitted', '']} empty={!hw.data?.length}>
              {hw.data?.map((h) => (
                <tr key={h.id}>
                  <td className="font-medium">{h.title}</td>
                  <td>{h.section}</td>
                  <td>{h.subject}</td>
                  <td className={h.dueDate < todayISO() ? 'text-muted' : ''}>{formatDate(h.dueDate)}</td>
                  <td>{h.submitted} / {h.students} {h.toReview > 0 && <Badge tone="warn">{h.toReview} to check</Badge>}</td>
                  <td className="text-right"><Button size="sm" onClick={() => setOpen(h.id)}>Submissions</Button></td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      {tab === 'syllabus' && (
        <Card pad={false}>
          <Table head={['Class', 'Subject', 'Progress', '']} empty={!syl.data?.length}>
            {syl.data?.map((s) => (
              <tr key={s.sectionId + s.subject}>
                <td>{s.section}</td><td>{s.subject}</td>
                <td className="w-1/2"><div className="h-2 rounded bg-[#e9ecf0]"><div className="h-2 rounded bg-accent" style={{ width: `${s.percent}%` }} /></div></td>
                <td>{s.done} / {s.total} topics</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {tab === 'plans' && <ResourceManager resource="lessonPlans" />}
      {tab === 'materials' && <ResourceManager resource="studyMaterials" />}
      {adding && <HomeworkModal onClose={() => setAdding(false)} />}
      {open && <Submissions id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function HomeworkModal({ onClose }: { onClose: () => void }) {
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const subjects = useOptions('subjects');
  const [v, setV] = useState({ sectionId: '', subjectId: '', title: '', description: '', dueDate: todayISO() });
  const save = useAction('POST', '/api/academics/homework', { invalidate: ['/api/academics'], success: 'Homework posted · parents notified', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Post homework" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!v.sectionId || !v.subjectId || !v.title} onClick={() => save.mutate({ ...v, description: v.description || null })}>Post</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Class *"><Select value={v.sectionId} onChange={(e) => setV({ ...v, sectionId: e.target.value })}><option value="">Choose…</option>{mine.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="Subject *"><Select value={v.subjectId} onChange={(e) => setV({ ...v, subjectId: e.target.value })}><option value="">Choose…</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="Title *" className="sm:col-span-2"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="e.g. Exercise 6.2, Q1–Q10" /></Field>
        <Field label="Instructions" className="sm:col-span-2"><Textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <Field label="Due date *"><Input type="date" min={todayISO()} value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function Submissions({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useGet<{ homework: { title: string }; students: { studentId: string; name: string; rollNo: number | null; submission: { id: string; text: string | null; fileUrl: string | null; status: string; remarks: string | null } | null }[] }>(`/api/academics/homework/${id}/submissions`);
  const review = useAction<{ id: string; status: string }>('PATCH', (b) => `/api/academics/submissions/${b.id}`, { invalidate: [`/api/academics/homework`], success: 'Saved' });
  return (
    <Modal open wide onClose={onClose} title={s.data?.homework.title ?? 'Submissions'}>
      {s.isLoading ? <Spinner /> : (
        <Table head={['#', 'Student', 'Submission', 'Status', '']}>
          {s.data?.students.map((x) => (
            <tr key={x.studentId}>
              <td className="text-muted">{x.rollNo}</td>
              <td className="font-medium">{x.name}</td>
              <td className="text-muted">{x.submission ? x.submission.text ?? (x.submission.fileUrl ? <a className="text-accent-ink" href={x.submission.fileUrl} target="_blank">File</a> : '—') : 'Not submitted'}</td>
              <td>{x.submission && <Badge tone={x.submission.status === 'checked' ? 'ok' : x.submission.status === 'redo' ? 'bad' : 'warn'}>{x.submission.status}</Badge>}</td>
              <td className="text-right whitespace-nowrap">{x.submission && x.submission.status === 'submitted' && (<><Button size="sm" onClick={() => review.mutate({ id: x.submission!.id, status: 'redo' })}>Redo</Button>{' '}<Button size="sm" variant="primary" onClick={() => review.mutate({ id: x.submission!.id, status: 'checked' })}>Checked</Button></>)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Modal>
  );
}
