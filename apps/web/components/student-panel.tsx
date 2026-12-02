'use client';
import { formatDate, formatINR, fullName } from '@erp/shared';
import { useState } from 'react';
import { openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useGet } from '@/lib/hooks';
import { Avatar, Badge, Button, Card, KV, Spinner, Tabs } from './ui';

export interface Profile {
  student: {
    id: string;
    firstName: string;
    lastName: string | null;
    admissionNo: string;
    rollNo: number | null;
    dob: string | null;
    gender: string | null;
    house: string | null;
    bloodGroup: string | null;
    address: string | null;
    medicalNotes: string | null;
    status: string;
  };
  section: string;
  guardians: { id: string; name: string; relation: string | null; phone: string; email: string | null; isPrimary: boolean; hasApp: boolean }[];
  attendance: number | null;
  fees: { totalDue: number; nextDueDate: string | null; lines: { id: string; title: string; amount: string; discount: string; paid: string; dueDate: string; status: string; balance: number }[] };
  documents: { id: string; name: string; url: string }[];
  results: { examId: string; exam: string; pct: number }[];
}

const mask = (p: string) => p.replace(/^(\+91)?(\d{2})\d{6}(\d{2})$/, '$2XXX XXX$3');

export function StudentPanel({ id, compact }: { id: string; compact?: boolean }) {
  const p = useGet<Profile>(`/api/students/${id}/profile`);
  const { can } = useAuth();
  const [tab, setTab] = useState<'overview' | 'fees' | 'marks' | 'documents'>('overview');
  if (p.isLoading || !p.data) return <Card><Spinner /></Card>;
  const { student: s, guardians, fees, results, documents } = p.data;
  const latest = results.at(-1);
  return (
    <Card>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3.5">
          <Avatar size={64} />
          <div>
            <div className="text-lg font-bold">{fullName(s)}</div>
            <div className="text-[13px] text-muted">
              {p.data.section} · Roll {s.rollNo ?? '—'} · {s.admissionNo}
            </div>
          </div>
        </div>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'fees', label: 'Fees', hidden: !can('fees:view') },
            { id: 'marks', label: 'Marks' },
            { id: 'documents', label: 'Documents' },
          ]}
        />
        {tab === 'overview' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-canvas p-3">
                <div className="text-xs text-muted">Attendance</div>
                <div className="text-xl font-bold">{p.data.attendance === null ? '—' : `${p.data.attendance}%`}</div>
              </div>
              <div className="rounded-lg bg-canvas p-3">
                <div className="text-xs text-muted">{latest ? latest.exam : 'Latest exam'}</div>
                <div className="text-xl font-bold">{latest ? `${latest.pct}%` : '—'}</div>
              </div>
            </div>
            <KV
              rows={[
                ['Date of birth', formatDate(s.dob)],
                ...guardians.map((g) => [g.relation ? g.relation[0]!.toUpperCase() + g.relation.slice(1) : 'Guardian', <span key={g.id}>{g.name} · {mask(g.phone)} {g.hasApp && <Badge tone="accent">App</Badge>}</span>] as [string, React.ReactNode]),
                ['House', s.house ?? '—'],
                ['Blood group', s.bloodGroup ?? '—'],
                ['Medical note', s.medicalNotes ?? 'None'],
                ...(compact ? [] : ([['Address', s.address ?? '—']] as [string, string][])),
              ]}
            />
            {can('fees:view') && (
              <div className="flex justify-between rounded-lg bg-canvas p-3 text-[13px]">
                <span className="text-muted">Fees due</span>
                <span className={fees.totalDue > 0 ? 'font-semibold text-warn' : 'font-semibold text-ok'}>{fees.totalDue > 0 ? formatINR(fees.totalDue) : 'All paid'}</span>
              </div>
            )}
          </>
        )}
        {tab === 'fees' && (
          <div className="flex flex-col gap-2 text-[13px]">
            {fees.lines.map((l) => (
              <div key={l.id} className="flex justify-between border-b border-line-soft py-2">
                <div>
                  <div className="font-medium">{l.title}</div>
                  <div className="text-xs text-muted">Due {formatDate(l.dueDate)}</div>
                </div>
                <div className="text-right">
                  <div>{formatINR(Number(l.amount) - Number(l.discount))}</div>
                  <Badge tone={l.status === 'paid' ? 'ok' : l.balance > 0 && l.dueDate < new Date().toISOString().slice(0, 10) ? 'bad' : 'warn'}>{l.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
        {tab === 'marks' && (
          <div className="flex flex-col gap-2 text-[13px]">
            {results.length ? results.map((r) => (
              <div key={r.examId} className="flex items-center justify-between border-b border-line-soft py-2">
                <span>{r.exam}</span>
                <span className="flex items-center gap-2">
                  <b>{r.pct}%</b>
                  <Button size="sm" onClick={() => openFile(`/api/exams/${r.examId}/report-card/${s.id}`)}>Report card</Button>
                </span>
              </div>
            )) : <p className="text-muted">No marks yet.</p>}
          </div>
        )}
        {tab === 'documents' && (
          <div className="flex flex-col gap-2 text-[13px]">
            {documents.length ? documents.map((d) => <a key={d.id} href={d.url} target="_blank" className="text-accent-ink">{d.name}</a>) : <p className="text-muted">No documents uploaded.</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {can('communication:create') && <a href={`/communication?tab=chat&student=${s.id}`} className="flex-1"><Button className="w-full">Message parent</Button></a>}
          <Button className="flex-1" onClick={() => openFile(`/api/students/${s.id}/certificate/bonafide`)}>
            Bonafide certificate
          </Button>
        </div>
      </div>
    </Card>
  );
}
