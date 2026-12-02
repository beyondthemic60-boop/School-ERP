'use client';
import { todayISO } from '@erp/shared';
import clsx from 'clsx';
import { useState } from 'react';
import { Button, Card, Empty, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useGet, useOptions } from '@/lib/hooks';

interface Def { key: string; title: string; group: string; params: string[] }

export default function ReportsPage() {
  const { can } = useAuth();
  const list = useGet<Def[]>('/api/reports');
  const [key, setKey] = useState<string | null>(null);
  const def = list.data?.find((r) => r.key === key);
  const [p, setP] = useState<Record<string, string>>({ from: `${todayISO().slice(0, 7)}-01`, to: todayISO(), month: todayISO().slice(0, 7) });
  const sections = useOptions('sections');
  const exams = useOptions('exams');
  const qs = def ? new URLSearchParams(Object.fromEntries(def.params.filter((k) => p[k]).map((k) => [k, p[k]!]))).toString() : '';
  const data = useGet<{ columns: string[]; rows: Record<string, unknown>[] }>(def && (!def.params.includes('examId') || p.examId) ? `/api/reports/${def.key}?${qs}` : null);
  const groups = [...new Set(list.data?.map((r) => r.group))];
  return (
    <>
      <PageHeader title="Reports" />
      <div className="flex flex-wrap items-start gap-5">
        <Card className="flex-[1_1_240px]" pad={false}>
          {groups.map((g) => (
            <div key={g} className="border-b border-line-soft px-3 py-2 last:border-0">
              <div className="px-2 py-1 text-xs font-semibold text-muted uppercase">{g}</div>
              {list.data?.filter((r) => r.group === g).map((r) => (
                <button key={r.key} onClick={() => setKey(r.key)} className={clsx('block w-full rounded-lg px-2 py-1.5 text-left', key === r.key ? 'bg-accent-soft font-semibold text-accent-ink' : 'hover:bg-canvas')}>{r.title}</button>
              ))}
            </div>
          ))}
        </Card>
        <div className="flex flex-[3_1_560px] flex-col gap-4">
          {!def ? <Card><Empty>Choose a report.</Empty></Card> : (
            <Card pad={false} title={def.title} action={can('reports:export') && <Button size="sm" onClick={() => openFile(`/api/reports/${def.key}?${qs}&format=csv`, `${def.key}.csv`)}>Download CSV</Button>}>
              {def.params.length > 0 && (
                <div className="flex flex-wrap gap-3 border-b border-line p-4">
                  {def.params.includes('from') && <Field label="From"><Input type="date" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /></Field>}
                  {def.params.includes('to') && <Field label="To"><Input type="date" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} /></Field>}
                  {def.params.includes('month') && <Field label="Month"><Input type="month" value={p.month} onChange={(e) => setP({ ...p, month: e.target.value })} /></Field>}
                  {def.params.includes('sectionId') && <Field label="Class"><Select value={p.sectionId ?? ''} onChange={(e) => setP({ ...p, sectionId: e.target.value })}><option value="">All</option>{sections.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>}
                  {def.params.includes('examId') && <Field label="Exam"><Select value={p.examId ?? ''} onChange={(e) => setP({ ...p, examId: e.target.value })}><option value="">Choose…</option>{exams.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>}
                </div>
              )}
              {data.isLoading ? <Spinner /> : !data.data ? <Empty>Choose the options above.</Empty> : (
                <>
                  <div className="px-5 pt-3 text-[13px] text-muted">{data.data.rows.length.toLocaleString('en-IN')} rows</div>
                  <Table head={data.data.columns.map((c) => c.replace(/_/g, ' '))} empty={!data.data.rows.length}>
                    {data.data.rows.slice(0, 500).map((r, i) => <tr key={i}>{data.data!.columns.map((c) => <td key={c}>{r[c] === null ? '—' : typeof r[c] === 'number' ? (r[c] as number).toLocaleString('en-IN') : String(r[c]).replace(/T.*Z$/, '')}</td>)}</tr>)}
                  </Table>
                </>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
