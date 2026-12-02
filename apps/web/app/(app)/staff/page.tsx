'use client';
import { ROLES, ROLE_LABELS, formatINR, todayISO } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Table, Tabs } from '@/components/ui';
import { openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useGet } from '@/lib/hooks';

export default function StaffPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'staff' | 'payroll' | 'leave'>('staff');
  const [login, setLogin] = useState<{ id: string; name: string; email: string | null } | null>(null);
  return (
    <>
      <PageHeader title="Staff and payroll" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'staff', label: 'Staff' }, { id: 'payroll', label: 'Payroll', hidden: !can('payroll:view') }, { id: 'leave', label: 'Leave types' }]} />
      {tab === 'staff' && (
        <ResourceManager
          resource="staff"
          rowActions={(r) => (!r.userId && can('users:create') ? <Button size="sm" className="mr-2" onClick={() => setLogin({ id: r.id, name: String(r.name), email: (r.email as string) ?? null })}>Create login</Button> : null)}
        />
      )}
      {tab === 'payroll' && <Payroll />}
      {tab === 'leave' && <ResourceManager resource="leaveTypes" />}
      {login && <LoginModal staff={login} onClose={() => setLogin(null)} />}
    </>
  );
}

function LoginModal({ staff, onClose }: { staff: { id: string; name: string; email: string | null }; onClose: () => void }) {
  const [v, setV] = useState({ email: staff.email ?? '', password: '', role: 'teacher' });
  const save = useAction('POST', `/api/setup/staff/${staff.id}/login`, { invalidate: ['/api/r/staff'], success: `Login created for ${staff.name}`, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Create login for ${staff.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!v.email || v.password.length < 8} onClick={() => save.mutate({ email: v.email, password: v.password, roles: [v.role] })}>Create</Button></>}>
      <div className="grid gap-4">
        <Field label="Email"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        <Field label="Temporary password" hint="At least 8 characters; ask them to change it after signing in"><Input type="text" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></Field>
        <Field label="Role"><Select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>{ROLES.filter((r) => r !== 'parent' && r !== 'student').map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}

function Payroll() {
  const { can } = useAuth();
  const runs = useGet<{ id: string; month: string; status: string; totalNet: string | null }[]>('/api/hr/payroll');
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [open, setOpen] = useState<string | null>(null);
  const run = useAction<{ month: string }, { runId: string; staff: number }>('POST', '/api/hr/payroll/run', { invalidate: ['/api/hr/payroll'], success: (r) => `Payroll calculated for ${r.staff} staff`, onSuccess: (r) => setOpen(r.runId) });
  return (
    <>
      <Card title="Run payroll" action={can('payroll:create') && <div className="flex gap-2"><Input type="month" aria-label="Month" className="h-8 w-auto" value={month} onChange={(e) => setMonth(e.target.value)} /><Button size="sm" variant="primary" loading={run.isPending} onClick={() => run.mutate({ month })}>Calculate</Button></div>}>
        <p className="text-[13px] text-muted">Pay is pro-rated for unpaid leave and absences. EPF (12% of basic, capped at ₹15,000) and professional tax (₹200 above ₹15,000 gross) are deducted. TDS is not calculated — add it with your CA. A draft can be recalculated until it is approved.</p>
      </Card>
      <Card pad={false} title="Payroll runs">
        <Table head={['Month', 'Status', 'Net pay', '']} empty={!runs.data?.length}>
          {runs.data?.map((r) => (
            <tr key={r.id}>
              <td className="font-medium">{r.month}</td>
              <td><Badge tone={r.status === 'paid' ? 'ok' : r.status === 'approved' ? 'accent' : 'warn'}>{r.status}</Badge></td>
              <td>{r.totalNet ? formatINR(Number(r.totalNet)) : '—'}</td>
              <td className="text-right"><Button size="sm" onClick={() => setOpen(r.id)}>Open</Button></td>
            </tr>
          ))}
        </Table>
      </Card>
      {open && <RunModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function RunModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const r = useGet<{ run: { month: string; status: string }; payslips: { id: string; name: string; designation: string | null; workingDays: number; paidDays: string; gross: string; deductions: { name: string; amount: number }[]; net: string }[] }>(`/api/hr/payroll/${id}`);
  const approve = useAction('POST', `/api/hr/payroll/${id}/approve`, { invalidate: ['/api/hr/payroll'], success: 'Approved · staff notified' });
  const paid = useAction('POST', `/api/hr/payroll/${id}/mark-paid`, { invalidate: ['/api/hr/payroll'], success: 'Marked as paid' });
  const status = r.data?.run.status;
  return (
    <Modal open wide onClose={onClose} title={`Payroll · ${r.data?.run.month ?? ''}`} footer={
      <>
        {status !== 'draft' && can('payroll:export') && <Button onClick={() => openFile(`/api/hr/payroll/${id}/bank-file`, `salary-${r.data?.run.month}.csv`)}>Bank transfer file</Button>}
        {status === 'draft' && can('payroll:approve') && <Button variant="primary" loading={approve.isPending} onClick={() => approve.mutate(undefined)}>Approve</Button>}
        {status === 'approved' && can('payroll:approve') && <Button variant="primary" loading={paid.isPending} onClick={() => paid.mutate(undefined)}>Mark as paid</Button>}
      </>
    }>
      {r.isLoading ? <Spinner /> : (
        <Table head={['Staff', 'Paid days', 'Gross', 'Deductions', 'Net', '']}>
          {r.data?.payslips.map((p) => (
            <tr key={p.id}>
              <td><div className="font-medium">{p.name}</div><div className="text-xs text-muted">{p.designation}</div></td>
              <td>{p.paidDays} / {p.workingDays}</td>
              <td>{formatINR(Number(p.gross))}</td>
              <td className="text-muted">{p.deductions.map((d) => `${d.name} ${formatINR(d.amount)}`).join(', ') || '—'}</td>
              <td className="font-semibold">{formatINR(Number(p.net))}</td>
              <td><Button size="sm" onClick={() => openFile(`/api/hr/payslips/${p.id}/pdf`)}>Payslip</Button></td>
            </tr>
          ))}
        </Table>
      )}
    </Modal>
  );
}
