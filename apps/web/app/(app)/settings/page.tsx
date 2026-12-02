'use client';
import { useEffect, useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Button, Card, Field, Input, PageHeader, Select, Table, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

type Tab = 'school' | 'classes' | 'users' | 'promote' | 'audit';

export default function SettingsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>('school');
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'school', label: 'School' }, { id: 'classes', label: 'Classes and subjects' }, { id: 'users', label: 'Users', hidden: !can('users:view') }, { id: 'promote', label: 'Year-end promotion', hidden: !can('setup:edit') }, { id: 'audit', label: 'Audit log', hidden: !can('audit:view') }]} />
      {tab === 'school' && <School />}
      {tab === 'classes' && <div className="flex flex-col gap-5"><ResourceManager resource="academicYears" /><ResourceManager resource="classes" /><ResourceManager resource="sections" /><ResourceManager resource="subjects" /></div>}
      {tab === 'users' && <ResourceManager resource="users" />}
      {tab === 'promote' && <Promote />}
      {tab === 'audit' && <Audit />}
    </>
  );
}

function School() {
  const o = useGet<{ school: { name: string; board: string | null; address: string | null; phone: string | null; email: string | null; code: string; settings: { lowAttendanceThreshold?: number; receiptPrefix?: string; gstin?: string } }; currentYear: { name: string } | null; counts: Record<string, number> }>('/api/setup/overview');
  const [v, setV] = useState({ name: '', board: '', address: '', phone: '', email: '', threshold: '75', prefix: '', gstin: '' });
  useEffect(() => {
    const s = o.data?.school;
    if (s) setV({ name: s.name, board: s.board ?? '', address: s.address ?? '', phone: s.phone ?? '', email: s.email ?? '', threshold: String(s.settings?.lowAttendanceThreshold ?? 75), prefix: s.settings?.receiptPrefix ?? '', gstin: s.settings?.gstin ?? '' });
  }, [o.data]);
  const save = useAction('PATCH', '/api/setup/school', { invalidate: ['/api/setup'], success: 'Saved' });
  return (
    <Card title={`School code ${o.data?.school.code ?? ''} · ${o.data?.currentYear?.name ?? 'no current year'}`} action={<Button variant="primary" loading={save.isPending} onClick={() => save.mutate({ name: v.name, board: v.board, address: v.address, phone: v.phone, email: v.email || undefined, settings: { lowAttendanceThreshold: Number(v.threshold), receiptPrefix: v.prefix, gstin: v.gstin || undefined } })}>Save</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="School name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Board"><Input value={v.board} onChange={(e) => setV({ ...v, board: e.target.value })} placeholder="CBSE / ICSE / State Board" /></Field>
        <Field label="Address" className="sm:col-span-2"><Input value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} /></Field>
        <Field label="Phone"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        <Field label="Low attendance alert below (%)"><Input type="number" min={0} max={100} value={v.threshold} onChange={(e) => setV({ ...v, threshold: e.target.value })} /></Field>
        <Field label="Receipt number prefix"><Input value={v.prefix} maxLength={10} onChange={(e) => setV({ ...v, prefix: e.target.value })} /></Field>
        <Field label="GSTIN (printed on receipts)"><Input value={v.gstin} onChange={(e) => setV({ ...v, gstin: e.target.value })} /></Field>
      </div>
    </Card>
  );
}

function Promote() {
  const sections = useOptions('sections');
  const [moves, setMoves] = useState<Record<string, string>>({});
  const run = useAction<object, { promoted: number; graduated: number }>('POST', '/api/setup/promote', { invalidate: ['/api/students', '/api/r/students'], success: (r) => `${r.promoted} promoted · ${r.graduated} graduated` });
  const all = sections.data ?? [];
  return (
    <Card title="Move every student up a class" action={<Button variant="primary" loading={run.isPending} disabled={!Object.keys(moves).length} onClick={() => confirm('Promote all students as mapped below? This cannot be undone automatically.') && run.mutate({ moves: Object.entries(moves).map(([fromSectionId, to]) => ({ fromSectionId, toSectionId: to === 'graduate' ? null : to })) })}>Promote</Button>}>
      <p className="mb-4 text-[13px] text-muted">For each section choose where its students go next year. Choose &quot;Graduate&quot; for the final class. Do this after creating next year&apos;s sections. Mark detained students first by moving them manually.</p>
      <Table head={['From', 'To']}>
        {all.map((s) => (
          <tr key={s.id}>
            <td className="font-medium">{s.label}</td>
            <td><Select aria-label={`Promote ${s.label} to`} className="h-9" value={moves[s.id] ?? ''} onChange={(e) => setMoves((m) => { const n = { ...m }; if (e.target.value) n[s.id] = e.target.value; else delete n[s.id]; return n; })}><option value="">Don&apos;t move</option><option value="graduate">Graduate (alumni)</option>{all.filter((x) => x.id !== s.id).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

function Audit() {
  const a = useGet<{ id: string; at: string; userId: string | null; action: string; entity: string; entityId: string | null }[]>('/api/setup/audit?limit=200');
  return (
    <Card pad={false} title="Recent changes">
      <Table head={['When', 'Action', 'Record']}>
        {a.data?.map((x) => <tr key={x.id}><td className="whitespace-nowrap">{new Date(x.at).toLocaleString('en-IN')}</td><td className="capitalize">{x.action.replace(/_/g, ' ')}</td><td className="text-muted">{x.entity}</td></tr>)}
      </Table>
    </Card>
  );
}
