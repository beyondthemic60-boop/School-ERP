'use client';
import { PAYMENT_MODES, formatDate, formatINR, formatINRShort, todayISO } from '@erp/shared';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Empty, Field, Input, PageHeader, Select, Spinner, Stat, Table, Tabs } from '@/components/ui';
import { openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

type Tab = 'collect' | 'defaulters' | 'transactions' | 'concessions' | 'structures' | 'expenses';

export default function FeesPage() {
  return (
    <Suspense>
      <Fees />
    </Suspense>
  );
}

function Fees() {
  const sp = useSearchParams();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? (can('fees:create') ? 'collect' : 'defaulters'));
  const sum = useGet<{ collectedThisMonth: number; dueThisMonth: number; outstanding: number; overdue30Students: number; onlineShare: number }>('/api/fees/summary');
  const remind = useAction('POST', '/api/fees/reminders', { success: (r: { students: number }) => `Reminders sent for ${r.students} students` });
  return (
    <>
      <PageHeader
        title="Fees"
        actions={
          <>
            {can('fees:export') && <Button onClick={() => openFile(`/api/fees/export/tally?from=${todayISO().slice(0, 7)}-01`, 'fee-receipts.csv')}>Export to Tally</Button>}
            {can('fees:edit') && <Button loading={remind.isPending} onClick={() => remind.mutate({ overdueDays: 0 })}>Send reminders</Button>}
          </>
        }
      />
      {sum.data && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          <Stat label="Collected this month" value={formatINRShort(sum.data.collectedThisMonth)} />
          <Stat label="Outstanding" value={formatINRShort(sum.data.outstanding)} />
          <Stat label="Overdue > 30 days" value={`${sum.data.overdue30Students} students`} tone="bad" />
          <Stat label="Paid online" value={`${sum.data.onlineShare}%`} />
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'collect', label: 'Collect fee', hidden: !can('fees:create') },
          { id: 'defaulters', label: 'Defaulters' },
          { id: 'transactions', label: 'Transactions' },
          { id: 'concessions', label: 'Concessions' },
          { id: 'structures', label: 'Fee structures' },
          { id: 'expenses', label: 'Expenses' },
        ]}
      />
      {tab === 'collect' && <Collect />}
      {tab === 'defaulters' && <Defaulters />}
      {tab === 'transactions' && <Transactions />}
      {tab === 'concessions' && <Concessions />}
      {tab === 'structures' && <Structures />}
      {tab === 'expenses' && <ResourceManager resource="expenses" />}
    </>
  );
}

interface Line { id: string; title: string; amount: string; discount: string; paid: string; dueDate: string; status: string; balance: number }

function Collect() {
  const students = useOptions('students');
  const [search, setSearch] = useState('');
  const [studentId, setStudentId] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<string>('cash');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayISO());
  const fees = useGet<{ lines: Line[]; totalDue: number }>(studentId ? `/api/fees/students/${studentId}` : null);
  const today = useGet<{ id: string; name: string; section: string; amount: number; mode: string; paidAt: string; receiptNo: string }[]>(`/api/fees/transactions?from=${todayISO()}`);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q.length < 2 ? [] : (students.data ?? []).filter((s) => s.label.toLowerCase().includes(q)).slice(0, 8);
  }, [search, students.data]);
  const open = fees.data?.lines.filter((l) => l.balance > 0 && l.status !== 'waived') ?? [];
  const total = open.filter((l) => sel.has(l.id)).reduce((a, l) => a + l.balance, 0);
  const collect = useAction<object, { paymentId: string; receiptNo: string }>('POST', '/api/fees/collect', {
    invalidate: ['/api/fees', '/api/dashboard', '/api/students'],
    success: (r) => `Payment recorded · ${r.receiptNo}`,
    onSuccess: (r) => {
      setSel(new Set());
      setReference('');
      openFile(`/api/fees/receipts/${r.paymentId}`);
    },
  });
  const link = useAction<object, { orderId: string }>('POST', '/api/fees/orders', { success: 'Payment request created — the parent can pay it in the app' });

  return (
    <div className="flex flex-wrap items-start gap-5">
      <Card className="flex-[3_1_480px]">
        <div className="flex flex-col gap-4">
          <Field label="Student">
            <div className="relative">
              <Input placeholder="Type a name or admission no." value={search} onChange={(e) => { setSearch(e.target.value); }} />
              {matches.length > 0 && search !== students.data?.find((s) => s.id === studentId)?.label && (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-line bg-white shadow-lg">
                  {matches.map((m) => (
                    <li key={m.id}>
                      <button className="w-full px-3 py-2 text-left hover:bg-canvas" onClick={() => { setStudentId(m.id); setSearch(m.label); setSel(new Set()); }}>
                        {m.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Field>
          {studentId && (fees.isLoading ? <Spinner /> : (
            <>
              <Table head={['', 'Item', 'Due date', 'Amount', 'Status']}>
                {fees.data?.lines.map((l) => {
                  const isOpen = l.balance > 0 && l.status !== 'waived';
                  const overdue = isOpen && l.dueDate < todayISO();
                  return (
                    <tr key={l.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${l.title}`}
                          disabled={!isOpen}
                          checked={sel.has(l.id)}
                          onChange={(e) => {
                            const n = new Set(sel);
                            e.target.checked ? n.add(l.id) : n.delete(l.id);
                            setSel(n);
                          }}
                        />
                      </td>
                      <td className={isOpen ? 'font-semibold' : ''}>{l.title}{Number(l.discount) > 0 && <span className="ml-1 text-xs text-muted">(−{formatINR(Number(l.discount))})</span>}</td>
                      <td>{formatDate(l.dueDate)}</td>
                      <td>{formatINR(isOpen ? l.balance : Number(l.amount) - Number(l.discount))}</td>
                      <td><Badge tone={!isOpen ? 'ok' : overdue ? 'bad' : 'warn'}>{!isOpen ? (l.status === 'waived' ? 'Waived' : 'Paid') : overdue ? 'Overdue' : 'Due'}</Badge></td>
                    </tr>
                  );
                })}
              </Table>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
                <Field label="Payment mode">
                  <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                    {PAYMENT_MODES.filter((m) => m !== 'online').map((m) => <option key={m} value={m}>{m === 'upi' ? 'UPI (counter)' : m.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())}</option>)}
                  </Select>
                </Field>
                <Field label="Reference no."><Input placeholder="Cheque / UTR no." value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
                <Field label="Date"><Input type="date" max={todayISO()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <div><div className="text-[13px] text-muted">Total to collect</div><div className="text-2xl font-bold">{formatINR(total)}</div></div>
                <div className="flex gap-2">
                  <Button disabled={!sel.size} loading={link.isPending} onClick={() => link.mutate({ studentId, studentFeeIds: [...sel] })}>Send payment link</Button>
                  <Button variant="primary" disabled={!sel.size} loading={collect.isPending} onClick={() => collect.mutate({ studentId, studentFeeIds: [...sel], mode, reference: reference || undefined, paidOn })}>
                    Record payment and print receipt
                  </Button>
                </div>
              </div>
            </>
          ))}
          {!studentId && <Empty>Search for a student to see what is due.</Empty>}
        </div>
      </Card>
      <Card className="flex-[2_1_280px]" title="Today's transactions">
        {today.data?.length ? (
          <>
            {today.data.slice(0, 8).map((t) => (
              <button key={t.id} onClick={() => openFile(`/api/fees/receipts/${t.id}`)} className="flex w-full justify-between gap-3 border-b border-line-soft py-3 text-left last:border-0 hover:bg-canvas">
                <div><div className="font-semibold">{t.name} · {t.section}</div><div className="text-xs text-muted">{t.mode.toUpperCase()} · {new Date(t.paidAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</div></div>
                <div className="font-semibold">{formatINR(t.amount)}</div>
              </button>
            ))}
            <div className="mt-3 flex justify-between rounded-lg bg-canvas p-3 text-[13px]"><span className="text-muted">Total today · {today.data.length} payments</span><span className="font-bold">{formatINRShort(today.data.reduce((a, t) => a + t.amount, 0))}</span></div>
          </>
        ) : <Empty>No payments yet today.</Empty>}
      </Card>
    </div>
  );
}

function Defaulters() {
  const [days, setDays] = useState('30');
  const d = useGet<{ studentId: string; name: string; section: string; amount: number; daysOverdue: number; lastReminderAt: string | null }[]>(`/api/fees/defaulters?overdueDays=${days}`);
  const remind = useAction<{ studentIds: string[] }, { students: number }>('POST', '/api/fees/reminders', { invalidate: ['/api/fees/defaulters'], success: (r: { students: number }) => `Reminders sent for ${r.students} students` });
  return (
    <Card pad={false} title={`${d.data?.length ?? '…'} students · ${formatINR(d.data?.reduce((a, x) => a + x.amount, 0) ?? 0)} overdue`} action={
      <div className="flex gap-2">
        <Select aria-label="Overdue by" className="h-8 w-auto text-[13px]" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="0">Any overdue</option><option value="30">Over 30 days</option><option value="60">Over 60 days</option><option value="90">Over 90 days</option>
        </Select>
        <Button size="sm" variant="primary" disabled={!d.data?.length} loading={remind.isPending} onClick={() => remind.mutate({ studentIds: d.data!.map((x) => x.studentId) })}>Remind all</Button>
      </div>
    }>
      {d.isLoading ? <Spinner /> : (
        <Table head={['Student', 'Class', 'Outstanding', 'Overdue', 'Last reminder']} empty={!d.data?.length}>
          {d.data?.map((x) => (
            <tr key={x.studentId}>
              <td><a className="hover:text-accent-ink" href={`/students/${x.studentId}`}>{x.name}</a></td>
              <td>{x.section}</td>
              <td>{formatINR(x.amount)}</td>
              <td className={x.daysOverdue > 45 ? 'text-bad' : 'text-warn'}>{x.daysOverdue} days</td>
              <td className="text-muted">{x.lastReminderAt ? formatDate(x.lastReminderAt) : 'Never'}</td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function Transactions() {
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const t = useGet<{ id: string; receiptNo: string; name: string; section: string; amount: number; mode: string; paidAt: string }[]>(`/api/fees/transactions?from=${from}&to=${to}`);
  return (
    <Card pad={false} title={`${t.data?.length ?? 0} receipts · ${formatINR(t.data?.reduce((a, x) => a + x.amount, 0) ?? 0)}`} action={
      <div className="flex gap-2"><Input aria-label="From" type="date" className="h-8 w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /><Input aria-label="To" type="date" className="h-8 w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></div>
    }>
      <Table head={['Receipt', 'Date', 'Student', 'Class', 'Mode', 'Amount', '']} empty={!t.data?.length}>
        {t.data?.map((x) => (
          <tr key={x.id}>
            <td>{x.receiptNo}</td>
            <td>{formatDate(x.paidAt)}</td>
            <td>{x.name}</td>
            <td>{x.section}</td>
            <td className="uppercase">{x.mode}</td>
            <td>{formatINR(x.amount)}</td>
            <td><Button size="sm" onClick={() => openFile(`/api/fees/receipts/${x.id}`)}>Receipt</Button></td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

function Concessions() {
  const { can } = useAuth();
  const decide = useAction<{ id: string; decision: string }>('POST', (b) => `/api/fees/concessions/${b.id}/decision`, { invalidate: ['/api/r/concessions', '/api/fees', '/api/dashboard'], success: 'Saved' });
  return (
    <ResourceManager
      resource="concessions"
      rowActions={(r) =>
        r.status === 'pending' && can('fees:approve') ? (
          <span className="mr-2 inline-flex gap-1.5">
            <Button size="sm" onClick={() => decide.mutate({ id: r.id, decision: 'rejected' })}>Reject</Button>
            <Button size="sm" variant="primary" onClick={() => decide.mutate({ id: r.id, decision: 'approved' })}>Approve</Button>
          </span>
        ) : null
      }
    />
  );
}

function Structures() {
  const { can } = useAuth();
  const [structureId, setStructureId] = useState<string | null>(null);
  const gen = useAction<{ structureId: string }, { created: number }>('POST', '/api/fees/generate', { invalidate: ['/api/fees'], success: (r: { created: number }) => `${r.created} fee items created for students` });
  return (
    <div className="flex flex-col gap-5">
      <ResourceManager resource="feeHeads" />
      <ResourceManager
        resource="feeStructures"
        rowActions={(r) => (
          <span className="mr-2 inline-flex gap-1.5">
            <Button size="sm" onClick={() => setStructureId(r.id)}>Instalments</Button>
            {can('fees:create') && <Button size="sm" loading={gen.isPending} onClick={() => gen.mutate({ structureId: r.id })}>Bill students</Button>}
          </span>
        )}
      />
      {structureId && <ResourceManager resource="feeInstallments" title="Instalments of the selected structure" filters={{ structureId }} />}
    </div>
  );
}
