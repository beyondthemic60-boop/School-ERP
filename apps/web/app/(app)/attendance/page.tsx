'use client';
import { formatDate, todayISO } from '@erp/shared';
import clsx from 'clsx';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Spinner, Stat, Table, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet } from '@/lib/hooks';

type Tab = 'today' | 'mark' | 'register' | 'low' | 'leave' | 'staff';

export default function AttendancePage() {
  return (
    <Suspense>
      <Attendance />
    </Suspense>
  );
}

function Attendance() {
  const sp = useSearchParams();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? 'today');
  const [markSection, setMarkSection] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Attendance" />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'today', label: 'Today' },
          { id: 'mark', label: 'Mark attendance', hidden: !can('attendance:create') },
          { id: 'register', label: 'Monthly register' },
          { id: 'low', label: 'Low attendance' },
          { id: 'leave', label: 'Leave requests' },
          { id: 'staff', label: 'Staff', hidden: !can('hr:view') },
        ]}
      />
      {tab === 'today' && <Today onMark={can('attendance:create') ? (id) => { setMarkSection(id); setTab('mark'); } : undefined} />}
      {tab === 'mark' && <Mark initial={markSection} />}
      {tab === 'register' && <Register />}
      {tab === 'low' && <Low />}
      {tab === 'leave' && <Leave />}
      {tab === 'staff' && <Staff />}
    </>
  );
}

function Today({ onMark }: { onMark?: (id: string) => void }) {
  const [date, setDate] = useState(todayISO());
  const d = useGet<{ sections: { sectionId: string; label: string; students: number; marked: boolean; present: number; absent: number }[] }>(`/api/attendance/day?date=${date}`);
  const rows = d.data?.sections ?? [];
  const marked = rows.filter((r) => r.marked);
  const present = marked.reduce((a, r) => a + r.present, 0);
  const total = marked.reduce((a, r) => a + r.present + r.absent, 0);
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
        <Stat label="Present" value={total ? `${Math.round((present / total) * 1000) / 10}%` : '—'} sub={`${present} of ${total}`} />
        <Stat label="Absent" value={total - present} />
        <Stat label="Classes marked" value={`${marked.length} / ${rows.length}`} tone={marked.length < rows.length ? 'warn' : 'ok'} />
      </div>
      <Card pad={false} title="By class" action={<Input type="date" aria-label="Date" className="h-8 w-auto" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />}>
        {d.isLoading ? <Spinner /> : (
          <Table head={['Class', 'Students', 'Present', 'Absent', 'Status', '']}>
            {rows.map((r) => (
              <tr key={r.sectionId}>
                <td className="font-medium">{r.label}</td>
                <td>{r.students}</td>
                <td>{r.marked ? r.present : '—'}</td>
                <td className={r.absent ? 'text-bad' : ''}>{r.marked ? r.absent : '—'}</td>
                <td>{r.marked ? <Badge tone="ok">Marked</Badge> : <Badge tone="warn">Pending</Badge>}</td>
                <td className="text-right">{onMark && <Button size="sm" onClick={() => onMark(r.sectionId)}>{r.marked ? 'Edit' : 'Mark'}</Button>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

const NEXT: Record<string, string> = { P: 'A', A: 'L', L: 'H', H: 'P' };
const LOOK: Record<string, { label: string; cls: string }> = {
  P: { label: 'Present', cls: 'bg-ok-soft text-ok' },
  A: { label: 'Absent', cls: 'bg-bad text-white' },
  L: { label: 'Late', cls: 'bg-warn-soft text-warn' },
  H: { label: 'Half day', cls: 'bg-accent-soft text-accent-ink' },
};

function Mark({ initial }: { initial: string | null }) {
  const mine = useGet<{ id: string; label: string; markedAt: string | null }[]>('/api/attendance/my-sections');
  const [sectionId, setSectionId] = useState(initial ?? '');
  const [date, setDate] = useState(todayISO());
  const sheet = useGet<{ session: { submittedAt: string } | null; students: { id: string; name: string; rollNo: number | null; status: string | null; onLeave: boolean }[] }>(
    sectionId ? `/api/attendance/sheet?sectionId=${sectionId}&date=${date}` : null,
  );
  const [marks, setMarks] = useState<Record<string, string>>({});
  useEffect(() => {
    if (sheet.data) setMarks(Object.fromEntries(sheet.data.students.map((s) => [s.id, s.status ?? (s.onLeave ? 'A' : 'P')])));
  }, [sheet.data]);
  useEffect(() => {
    if (!sectionId && mine.data?.[0]) setSectionId(mine.data[0].id);
  }, [mine.data, sectionId]);
  const submit = useAction<object, { counts: Record<string, number>; parentsNotified: number }>('POST', '/api/attendance/mark', {
    invalidate: ['/api/attendance', '/api/dashboard'],
    success: (r) => `Saved · ${r.counts.A} absent${r.parentsNotified ? ` · ${r.parentsNotified} parents notified` : ''}`,
  });
  const counts = Object.values(marks).reduce<Record<string, number>>((a, s) => ({ ...a, [s]: (a[s] ?? 0) + 1 }), {});
  return (
    <Card
      pad={false}
      title={
        <span className="flex flex-wrap gap-2">
          <Select aria-label="Class" className="h-9 w-auto" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            {mine.data?.map((s) => <option key={s.id} value={s.id}>{s.label}{s.markedAt ? ' ✓' : ''}</option>)}
          </Select>
          <Input type="date" aria-label="Date" className="h-9 w-auto" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
        </span>
      }
      action={
        <div className="flex items-center gap-3 text-[13px]">
          <span className="text-ok">{counts.P ?? 0} present</span>
          <span className="text-bad">{counts.A ?? 0} absent</span>
          <span className="text-warn">{counts.L ?? 0} late</span>
          <Button variant="primary" loading={submit.isPending} disabled={!sheet.data?.students.length} onClick={() => submit.mutate({ sectionId, date, period: null, records: Object.entries(marks).filter(([, s]) => s !== 'P').map(([studentId, status]) => ({ studentId, status })) })}>
            {sheet.data?.session ? 'Update attendance' : 'Submit attendance'}
          </Button>
        </div>
      }
    >
      <p className="border-b border-line px-5 py-3 text-[13px] text-muted">Everyone starts Present. Click a student to mark Absent, again for Late, then Half day. Parents of absent students are notified on submit.</p>
      {!mine.data?.length && !mine.isLoading && <Empty>You are not assigned to any class.</Empty>}
      {sheet.isLoading ? <Spinner /> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {sheet.data?.students.map((s) => {
            const st = marks[s.id] ?? 'P';
            return (
              <button key={s.id} onClick={() => setMarks({ ...marks, [s.id]: NEXT[st]! })} className="flex min-h-[52px] items-center gap-3 border-b border-line-soft px-5 py-2 text-left hover:bg-canvas">
                <span className="w-7 text-[13px] text-muted">{String(s.rollNo ?? '').padStart(2, '0')}</span>
                <span className="flex-1 font-medium">{s.name}{s.onLeave && <span className="ml-1 text-xs text-muted">(on leave)</span>}</span>
                <span className={clsx('w-[76px] rounded-full py-1.5 text-center text-[13px] font-semibold', LOOK[st]!.cls)}>{LOOK[st]!.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function Register() {
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const [sectionId, setSectionId] = useState('');
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const sid = sectionId || mine.data?.[0]?.id;
  const r = useGet<{ days: string[]; rows: { studentId: string; name: string; rollNo: number | null; marks: Record<string, string>; percent: number | null }[] }>(sid ? `/api/attendance/register?sectionId=${sid}&month=${month}` : null);
  return (
    <Card pad={false} title={
      <span className="flex gap-2">
        <Select aria-label="Class" className="h-9 w-auto" value={sid ?? ''} onChange={(e) => setSectionId(e.target.value)}>{mine.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
        <Input type="month" aria-label="Month" className="h-9 w-auto" value={month} onChange={(e) => setMonth(e.target.value)} />
      </span>
    } action={<Button size="sm" onClick={() => window.print()}>Print</Button>}>
      {r.isLoading ? <Spinner /> : (
        <Table head={['#', 'Student', ...(r.data?.days.map((d) => d.slice(8)) ?? []), '%']}>
          {r.data?.rows.map((row) => (
            <tr key={row.studentId}>
              <td className="text-muted">{row.rollNo}</td>
              <td className="font-medium whitespace-nowrap">{row.name}</td>
              {r.data!.days.map((d) => {
                const m = row.marks[d];
                return <td key={d} className={clsx('text-center', m === 'A' && 'font-semibold text-bad', m === 'L' && 'text-warn', m === 'P' && 'text-muted')}>{m ?? '·'}</td>;
              })}
              <td className={clsx('font-semibold', (row.percent ?? 100) < 75 && 'text-bad')}>{row.percent ?? '—'}</td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function Low() {
  const l = useGet<{ studentId: string; name: string; section: string; percent: number }[]>('/api/attendance/low');
  return (
    <Card pad={false} title="Students below 75% attendance">
      {l.isLoading ? <Spinner /> : (
        <Table head={['Student', 'Class', 'Attendance']} empty={!l.data?.length}>
          {l.data?.map((s) => (
            <tr key={s.studentId}><td><a className="hover:text-accent-ink" href={`/students/${s.studentId}`}>{s.name}</a></td><td>{s.section}</td><td className="font-semibold text-bad">{s.percent}%</td></tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function Leave() {
  const l = useGet<{ id: string; kind: string; fromDate: string; toDate: string; reason: string; studentName: string | null; staffName: string | null; leaveType: string | null }[]>('/api/attendance/leave/pending');
  const decide = useAction<{ id: string; decision: string }>('POST', (b) => `/api/attendance/leave/${b.id}/decision`, { invalidate: ['/api/attendance/leave', '/api/dashboard'], success: 'Saved' });
  return (
    <Card pad={false} title="Waiting for a decision">
      <Table head={['For', 'Who', 'Dates', 'Reason', '']} empty={!l.data?.length}>
        {l.data?.map((x) => (
          <tr key={x.id}>
            <td><Badge tone={x.kind === 'staff' ? 'accent' : 'neutral'}>{x.kind}</Badge></td>
            <td className="font-medium">{x.staffName ?? x.studentName}</td>
            <td className="whitespace-nowrap">{formatDate(x.fromDate)}{x.toDate !== x.fromDate && ` – ${formatDate(x.toDate)}`}</td>
            <td>{x.leaveType ? `${x.leaveType} · ` : ''}{x.reason}</td>
            <td className="text-right whitespace-nowrap">
              <Button size="sm" onClick={() => decide.mutate({ id: x.id, decision: 'rejected' })}>Reject</Button>{' '}
              <Button size="sm" variant="primary" onClick={() => decide.mutate({ id: x.id, decision: 'approved' })}>Approve</Button>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

function Staff() {
  const { can } = useAuth();
  const [date, setDate] = useState(todayISO());
  const s = useGet<{ staff: { staffId: string; name: string; designation: string | null; status: string | null; checkInAt: string | null; onLeave: boolean }[] }>(`/api/attendance/staff?date=${date}`);
  const save = useAction<object>('POST', '/api/attendance/staff/mark', { invalidate: ['/api/attendance/staff'], success: 'Saved' });
  return (
    <Card pad={false} title="Staff attendance" action={<Input type="date" aria-label="Date" className="h-8 w-auto" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />}>
      <Table head={['Name', 'Designation', 'Check-in', 'Status']}>
        {s.data?.staff.map((x) => (
          <tr key={x.staffId}>
            <td className="font-medium">{x.name}</td>
            <td className="text-muted">{x.designation}</td>
            <td>{x.checkInAt ? new Date(x.checkInAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '—'}</td>
            <td>
              {x.onLeave ? <Badge tone="accent">On leave</Badge> : can('hr:edit') ? (
                <Select aria-label={`Status for ${x.name}`} className="h-8 w-28 text-[13px]" value={x.status ?? ''} onChange={(e) => save.mutate({ date, records: [{ staffId: x.staffId, status: e.target.value }] })}>
                  <option value="" disabled>Not marked</option><option value="P">Present</option><option value="A">Absent</option><option value="L">Late</option><option value="H">Half day</option>
                </Select>
              ) : x.status ?? '—'}
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}
