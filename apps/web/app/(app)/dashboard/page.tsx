'use client';
import { formatDate, formatINR, formatINRShort, type DashboardSummary } from '@erp/shared';
import clsx from 'clsx';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useAction, useGet } from '@/lib/hooks';
import { Button, Card, Empty, Spinner, Stat, Table } from '@/components/ui';

interface Pending {
  id: string;
  kind: string;
  fromDate: string;
  toDate: string;
  reason: string;
  studentName: string | null;
  staffName: string | null;
  leaveType: string | null;
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const d = useGet<DashboardSummary>('/api/dashboard');
  const leave = useGet<Pending[]>('/api/attendance/leave/pending');
  const decide = useAction<{ id: string; decision: string }>('POST', (b) => `/api/attendance/leave/${b.id}/decision`, {
    invalidate: ['/api/attendance/leave', '/api/dashboard'],
    success: 'Done',
  });
  const remind = useAction('POST', '/api/fees/reminders', { success: (r: { students: number }) => `Reminders sent for ${r.students} students` });

  if (d.isLoading || !d.data) return <Spinner />;
  const s = d.data;
  const hour = new Date().getHours();
  const pct = s.students.marked ? Math.round((s.students.present / s.students.marked) * 1000) / 10 : null;
  const feePct = s.fees.dueThisMonth ? Math.round((s.fees.collectedThisMonth / s.fees.dueThisMonth) * 100) : 0;
  const approvals = s.approvals.leave + s.approvals.concessions + s.approvals.marks;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, {user!.name}
          </h1>
          <div className="mt-1 text-muted">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        <div className="flex gap-2">
          {can('communication:create') && <Link href="/communication?compose=1"><Button>Send circular</Button></Link>}
          {can('admissions:create') && <Link href="/admissions"><Button variant="primary">+ New admission</Button></Link>}
        </div>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Stat
          label="Students present today"
          value={pct === null ? '—' : `${pct}%`}
          sub={`${s.students.present.toLocaleString('en-IN')} of ${s.students.marked.toLocaleString('en-IN')} marked · ${s.students.absent} absent${s.students.sectionsPending ? ` · ${s.students.sectionsPending} classes pending` : ''}`}
        />
        <Stat label="Staff present" value={`${s.staff.present} / ${s.staff.total}`} sub={`${s.staff.onLeave} on leave`} />
        {can('fees:view') && <Stat label={`Fees collected · ${new Date().toLocaleDateString('en-IN', { month: 'long' })}`} value={formatINRShort(s.fees.collectedThisMonth)} bar={feePct} sub={`${feePct}% of ${formatINRShort(s.fees.dueThisMonth)} due`} />}
        <Stat label="Pending approvals" value={approvals} sub={`${s.approvals.leave} leave · ${s.approvals.concessions} concession · ${s.approvals.marks} marks`} />
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-4">
        <Card title="Attendance this week" action={<Link href="/attendance" className="text-[13px] text-accent-ink">View report</Link>}>
          <div className="mt-5 flex h-40 items-end gap-5 border-b border-line px-2">
            {s.attendanceWeek.map((w) => (
              <div key={w.date} className="flex flex-1 flex-col items-center gap-1.5">
                <div className={clsx('text-xs', w.date === s.date ? 'font-semibold' : 'text-muted')}>{w.percent === null ? '—' : `${Math.round(w.percent)}%`}</div>
                <div
                  className={clsx('w-full rounded-t-md', w.percent === null ? 'bg-[#e9ecf0]' : w.date === s.date ? 'bg-accent' : 'bg-accent/30')}
                  style={{ height: w.percent === null ? 4 : Math.max(8, (w.percent - 50) * 2.4) }}
                />
              </div>
            ))}
          </div>
          <div className="flex gap-5 px-2 pt-2 text-xs text-muted">
            {s.attendanceWeek.map((w) => (
              <span key={w.date} className="flex-1 text-center">
                {new Date(`${w.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}
              </span>
            ))}
          </div>
        </Card>

        <Card title="Approvals inbox" action={<Link href="/attendance?tab=leave" className="text-[13px] text-accent-ink">See all</Link>}>
          {!leave.data?.length ? (
            <Empty>No requests waiting.</Empty>
          ) : (
            leave.data.slice(0, 3).map((l) => (
              <div key={l.id} className="flex items-center gap-3 border-b border-line-soft py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Leave · {l.staffName ?? l.studentName}</div>
                  <div className="truncate text-[13px] text-muted">
                    {formatDate(l.fromDate)}
                    {l.toDate !== l.fromDate && ` – ${formatDate(l.toDate)}`} · {l.leaveType ?? l.reason}
                  </div>
                </div>
                <Button size="sm" onClick={() => decide.mutate({ id: l.id, decision: 'rejected' })}>
                  Reject
                </Button>
                <Button size="sm" variant="primary" onClick={() => decide.mutate({ id: l.id, decision: 'approved' })}>
                  Approve
                </Button>
              </div>
            ))
          )}
          {s.approvals.concessions > 0 && (
            <Link href="/fees?tab=concessions" className="mt-2 block text-[13px] text-accent-ink">
              {s.approvals.concessions} fee concession{s.approvals.concessions > 1 ? 's' : ''} waiting →
            </Link>
          )}
        </Card>
      </div>

      <div className="flex flex-wrap gap-4">
        {can('fees:view') && (
          <Card
            className="flex-[2_1_480px]"
            title={`Fee overdue > 30 days · ${s.fees.overdue30Count} students`}
            action={
              <Button size="sm" loading={remind.isPending} onClick={() => remind.mutate({ overdueDays: 30 })}>
                Send reminders
              </Button>
            }
          >
            <Table head={['Student', 'Class', 'Due', 'Overdue']} empty={!s.overdue.length}>
              {s.overdue.map((o) => (
                <tr key={o.studentId}>
                  <td>
                    <Link href={`/students/${o.studentId}`} className="hover:text-accent-ink">
                      {o.name}
                    </Link>
                  </td>
                  <td>{o.section}</td>
                  <td>{formatINR(o.amount)}</td>
                  <td className={o.daysOverdue > 45 ? 'text-bad' : 'text-warn'}>{o.daysOverdue} days</td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        <Card className="flex-[1_1_280px]" title="Upcoming">
          <div className="flex flex-col gap-3">
            {s.upcoming.map((e) => {
              const dt = new Date(`${e.startDate}T00:00:00`);
              return (
                <div key={e.id} className="flex gap-3">
                  <div className="w-11 shrink-0 rounded-lg border border-line py-1 text-center">
                    <div className="text-[11px] text-muted uppercase">{dt.toLocaleDateString('en-IN', { month: 'short' })}</div>
                    <div className="font-bold">{dt.getDate()}</div>
                  </div>
                  <div>
                    <div className="font-semibold">{e.title}</div>
                    <div className="text-[13px] text-muted">{({ ptm: 'Parent–teacher meeting', fee_due: 'Fee due', exam: 'Exam', holiday: 'Holiday', event: 'Event' } as Record<string, string>)[e.kind ?? 'event'] ?? e.kind}</div>
                  </div>
                </div>
              );
            })}
            {!s.upcoming.length && <Empty>Nothing scheduled.</Empty>}
          </div>
        </Card>
      </div>
    </>
  );
}
