'use client';
import { getResource } from '@erp/shared';
import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { ResourceForm } from '@/components/resource';
import { Avatar, Badge, Button, Card, Modal, PageHeader, Pager, SearchInput, Select, Spinner, Table, Textarea } from '@/components/ui';
import { StudentPanel } from '@/components/student-panel';
import { api, openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useGet, useOptions } from '@/lib/hooks';
import { useQueryClient } from '@tanstack/react-query';

interface Item {
  id: string;
  name: string;
  admissionNo: string;
  section: string;
  rollNo: number | null;
  guardian: string | null;
  attendance: number | null;
  feeStatus: 'paid' | 'due' | 'overdue';
}

export default function StudentsPage() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const sections = useOptions('sections');
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(q && { q }), ...(sectionId && { sectionId }) });
  const list = useGet<{ items: Item[]; total: number }>(`/api/students?${qs}`);
  const current = selected ?? list.data?.items[0]?.id ?? null;

  return (
    <>
      <PageHeader
        eyebrow="Students"
        title="All students"
        count={list.data?.total.toLocaleString('en-IN')}
        actions={
          <>
            {can('students:create') && <Button onClick={() => setImporting(true)}>Import Excel / CSV</Button>}
            {can('reports:export') && <Button onClick={() => openFile('/api/reports/student-list?format=csv', 'students.csv')}>Export</Button>}
            {can('students:create') && (
              <Button variant="primary" onClick={() => setAdding(true)}>
                + Add student
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-start gap-5">
        <Card pad={false} className="flex-[2_1_520px]">
          <div className="flex flex-wrap gap-2 border-b border-line p-4">
            <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search by name or admission no." />
            <Select aria-label="Class and section" className="w-auto" value={sectionId} onChange={(e) => { setSectionId(e.target.value); setPage(1); }}>
              <option value="">Class: All</option>
              {sections.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </div>
          {list.isLoading ? (
            <Spinner />
          ) : (
            <Table head={['Student', 'Adm. no.', 'Class', 'Guardian', 'Attendance', 'Fees']} empty={!list.data?.items.length}>
              {list.data?.items.map((s) => (
                <tr key={s.id} onClick={() => setSelected(s.id)} className={clsx('cursor-pointer hover:bg-canvas', current === s.id && 'bg-[#f5f8ff]')}>
                  <td>
                    <button className="flex items-center gap-2.5 text-left" onClick={() => setSelected(s.id)}>
                      <Avatar />
                      <span className={current === s.id ? 'font-semibold' : ''}>{s.name}</span>
                    </button>
                  </td>
                  <td>{s.admissionNo}</td>
                  <td>{s.section}</td>
                  <td>{s.guardian ?? '—'}</td>
                  <td>{s.attendance === null ? '—' : `${s.attendance}%`}</td>
                  <td>
                    <Badge tone={s.feeStatus === 'paid' ? 'ok' : s.feeStatus === 'overdue' ? 'bad' : 'warn'}>{s.feeStatus === 'paid' ? 'Paid' : s.feeStatus === 'overdue' ? 'Overdue' : 'Due'}</Badge>
                  </td>
                </tr>
              ))}
            </Table>
          )}
          {list.data && <Pager page={page} pageSize={25} total={list.data.total} onPage={setPage} />}
        </Card>
        {current && (
          <aside aria-label="Student profile" className="flex-[1_1_300px]">
            <StudentPanel id={current} compact />
            <Link href={`/students/${current}`} className="mt-2 block">
              <Button variant="primary" className="w-full">
                Open full profile
              </Button>
            </Link>
          </aside>
        )}
      </div>
      {adding && <ResourceForm def={getResource('students')!} row={null} onClose={() => setAdding(false)} onSaved={(r) => setSelected(r.id)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </>
  );
}

const TEMPLATE = 'admission_no,first_name,last_name,dob,gender,class,section,roll_no,guardian_name,guardian_relation,guardian_phone,guardian_email\nGPS-2026-1001,Asha,Kumar,2018-05-14,female,Grade 2,A,31,Ravi Kumar,father,9811100011,ravi@example.com';

function ImportModal({ onClose }: { onClose: () => void }) {
  const [csv, setCsv] = useState('');
  const [report, setReport] = useState<{ total?: number; valid?: number; imported?: number; errors: { row: number; errors: string[] }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const run = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const r = await api<typeof report>('/api/students/import', { method: 'POST', json: { csv, dryRun } });
      setReport(r);
      if (!dryRun) qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/api/students') });
    } catch (e) {
      setReport({ errors: [{ row: 0, errors: [(e as Error).message] }] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Import students"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button loading={busy} disabled={!csv} onClick={() => run(true)}>
            Check file
          </Button>
          <Button variant="primary" loading={busy} disabled={!report || !!report.errors.length || !!report.imported} onClick={() => run(false)}>
            Import {report?.valid ?? ''} students
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        Save your Excel sheet as CSV with these columns, then choose the file or paste it below.{' '}
        <button className="text-accent-ink" onClick={() => setCsv(TEMPLATE)}>
          Use sample
        </button>
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        className="mb-3 block text-[13px]"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) setCsv(await f.text());
          setReport(null);
        }}
      />
      <Textarea rows={8} className="font-mono text-xs" value={csv} onChange={(e) => { setCsv(e.target.value); setReport(null); }} aria-label="CSV content" />
      {report && (
        <div className="mt-3 text-[13px]">
          {report.imported ? (
            <p className="font-semibold text-ok">Imported {report.imported} students.</p>
          ) : (
            <p>
              {report.valid ?? 0} of {report.total ?? 0} rows are ready.
            </p>
          )}
          {report.errors.map((e) => (
            <p key={e.row} className="text-bad">
              {e.row ? `Row ${e.row}: ` : ''}
              {e.errors.join('; ')}
            </p>
          ))}
        </div>
      )}
    </Modal>
  );
}
