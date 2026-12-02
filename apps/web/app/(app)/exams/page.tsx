'use client';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Spinner, Stat, Table, Tabs } from '@/components/ui';
import { openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

type Tab = 'marks' | 'results' | 'setup' | 'tests';
interface Exam { id: string; name: string; status: string; marksDeadline: string | null }

export default function ExamsPage() {
  const { can } = useAuth();
  const exams = useGet<{ items: Exam[] }>('/api/r/exams?pageSize=50');
  const [examId, setExamId] = useState('');
  const [tab, setTab] = useState<Tab>('marks');
  useEffect(() => {
    if (!examId && exams.data?.items[0]) setExamId((exams.data.items.find((e) => e.status === 'entry') ?? exams.data.items[0]).id);
  }, [exams.data, examId]);
  const exam = exams.data?.items.find((e) => e.id === examId);
  const status = useAction<{ status: string }>('POST', `/api/exams/${examId}/status`, { invalidate: ['/api/r/exams', '/api/exams'], success: 'Exam updated' });
  const NEXT: Record<string, { to: string; label: string; perm: 'exams:edit' | 'exams:approve' }> = {
    draft: { to: 'entry', label: 'Open marks entry', perm: 'exams:edit' },
    entry: { to: 'locked', label: 'Lock marks', perm: 'exams:approve' },
    locked: { to: 'published', label: 'Publish results to parents', perm: 'exams:approve' },
  };
  const next = exam && NEXT[exam.status];
  return (
    <>
      <PageHeader
        title="Exams and results"
        actions={
          <>
            <Select aria-label="Exam" className="w-auto" value={examId} onChange={(e) => setExamId(e.target.value)}>
              {exams.data?.items.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
            {exam && <Badge tone={exam.status === 'published' ? 'ok' : exam.status === 'entry' ? 'warn' : 'neutral'}>{exam.status === 'entry' ? 'Marks entry open' : exam.status}</Badge>}
            {next && can(next.perm) && <Button variant="primary" loading={status.isPending} onClick={() => confirm(`${next.label}?`) && status.mutate({ status: next.to })}>{next.label}</Button>}
            {exam?.status === 'locked' && can('exams:approve') && <Button onClick={() => status.mutate({ status: 'entry' })}>Unlock</Button>}
          </>
        }
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'marks', label: 'Marks entry' }, { id: 'results', label: 'Results and analysis' }, { id: 'tests', label: 'Online tests' }, { id: 'setup', label: 'Exam setup', hidden: !can('exams:create') }]} />
      {tab === 'marks' && examId && <MarksEntry examId={examId} />}
      {tab === 'results' && examId && <Results examId={examId} />}
      {tab === 'tests' && <ResourceManager resource="quizzes" />}
      {tab === 'setup' && (
        <div className="flex flex-col gap-5">
          <ResourceManager resource="exams" />
          {examId && <ResourceManager resource="examSubjects" title={`Papers in ${exam?.name ?? ''}`} filters={{ examId }} />}
          <ResourceManager resource="gradingScales" />
        </div>
      )}
    </>
  );
}

function MarksEntry({ examId }: { examId: string }) {
  const papers = useGet<{ papers: { id: string; classId: string; className: string; subject: string; maxMarks: number; entered: number }[] }>(`/api/exams/${examId}/papers`);
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const [sectionId, setSectionId] = useState('');
  const [paperId, setPaperId] = useState('');
  const sec = mine.data?.find((s) => s.id === sectionId);
  const forClass = papers.data?.papers.filter((p) => sec && sec.label.startsWith(`${p.className} `)) ?? [];
  useEffect(() => {
    if (sectionId || !mine.data || !papers.data) return;
    const withPapers = mine.data.find((s) => papers.data!.papers.some((p) => s.label.startsWith(`${p.className} `)));
    setSectionId((withPapers ?? mine.data[0])?.id ?? '');
  }, [mine.data, papers.data, sectionId]);
  useEffect(() => { if (forClass.length && !forClass.some((p) => p.id === paperId)) setPaperId(forClass[0]!.id); }, [forClass, paperId]);
  const sheet = useGet<{ editable: boolean; paper: { maxMarks: number }; students: { studentId: string; name: string; rollNo: number | null; marks: number | null; absent: boolean; remarks: string }[] }>(
    paperId && sectionId ? `/api/exams/marks-sheet?examSubjectId=${paperId}&sectionId=${sectionId}` : null,
  );
  const [rows, setRows] = useState<Record<string, { marks: string; absent: boolean }>>({});
  useEffect(() => {
    if (sheet.data) setRows(Object.fromEntries(sheet.data.students.map((s) => [s.studentId, { marks: s.marks === null ? '' : String(s.marks), absent: s.absent }])));
  }, [sheet.data]);
  const save = useAction<object>('POST', '/api/exams/marks', { invalidate: ['/api/exams'], success: 'Marks saved' });
  const max = sheet.data?.paper.maxMarks ?? 100;
  const invalid = Object.values(rows).some((r) => r.marks !== '' && (Number(r.marks) > max || Number(r.marks) < 0));
  return (
    <Card pad={false} title={
      <span className="flex flex-wrap gap-2">
        <Select aria-label="Class" className="h-9 w-auto" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>{mine.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
        <Select aria-label="Subject" className="h-9 w-auto" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
          {forClass.map((p) => <option key={p.id} value={p.id}>{p.subject} (out of {p.maxMarks})</option>)}
          {!forClass.length && <option value="">No papers for this class</option>}
        </Select>
      </span>
    } action={sheet.data?.editable && <Button variant="primary" disabled={invalid} loading={save.isPending} onClick={() => save.mutate({ examSubjectId: paperId, sectionId, entries: Object.entries(rows).map(([studentId, r]) => ({ studentId, marks: r.absent || r.marks === '' ? null : Number(r.marks), absent: r.absent })) })}>Save marks</Button>}>
      {sheet.data && !sheet.data.editable && <p className="border-b border-line bg-warn-soft px-5 py-2.5 text-[13px] text-warn">Marks entry is closed for this exam.</p>}
      {!forClass.length ? <Empty>No exam papers for this class.</Empty> : sheet.isLoading ? <Spinner /> : (
        <Table head={['#', 'Student', `Marks (max ${max})`, 'Absent']}>
          {sheet.data?.students.map((s) => {
            const r = rows[s.studentId] ?? { marks: '', absent: false };
            const bad = r.marks !== '' && (Number(r.marks) > max || Number(r.marks) < 0);
            return (
              <tr key={s.studentId}>
                <td className="text-muted">{s.rollNo}</td>
                <td className="font-medium">{s.name}</td>
                <td><Input aria-label={`Marks for ${s.name}`} type="number" min={0} max={max} step="0.5" disabled={!sheet.data?.editable || r.absent} value={r.marks} onChange={(e) => setRows({ ...rows, [s.studentId]: { ...r, marks: e.target.value } })} className={clsx('h-9 w-28', bad && 'border-bad')} /></td>
                <td><input type="checkbox" aria-label={`${s.name} absent`} disabled={!sheet.data?.editable} checked={r.absent} onChange={(e) => setRows({ ...rows, [s.studentId]: { marks: '', absent: e.target.checked } })} /></td>
              </tr>
            );
          })}
        </Table>
      )}
    </Card>
  );
}

function Results({ examId }: { examId: string }) {
  const sections = useOptions('sections');
  const [sectionId, setSectionId] = useState('');
  const q = sectionId ? `?sectionId=${sectionId}` : '';
  const an = useGet<{ students: number; classAverage: number | null; passRate: number | null; toppers: { name: string; percent: number; rank: number }[]; needSupport: { studentId: string; name: string; percent: number }[]; subjects: { subject: string; average: number; max: number; topper: { name: string; marks: number } | null }[] }>(`/api/exams/${examId}/analytics${q}`);
  const res = useGet<{ results: { studentId: string; name: string; total: number; max: number; percent: number; grade: string; rank: number; passed: boolean }[] }>(sectionId ? `/api/exams/${examId}/results${q}` : null);
  return (
    <>
      <Select aria-label="Class" className="w-auto self-start" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
        <option value="">Whole school</option>
        {sections.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </Select>
      {an.data && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          <Stat label="Students" value={an.data.students} />
          <Stat label="Average" value={an.data.classAverage === null ? '—' : `${an.data.classAverage}%`} />
          <Stat label="Pass rate" value={an.data.passRate === null ? '—' : `${an.data.passRate}%`} />
          <Stat label="Need support (< 40%)" value={an.data.needSupport.length} tone={an.data.needSupport.length ? 'warn' : undefined} />
        </div>
      )}
      <div className="flex flex-wrap gap-4">
        <Card className="flex-[1_1_360px]" title="Subject averages">
          <Table head={['Subject', 'Average', 'Top scorer']}>
            {an.data?.subjects.map((s) => (
              <tr key={s.subject}><td className="font-medium">{s.subject}</td><td>{s.average} / {s.max}</td><td className="text-muted">{s.topper ? `${s.topper.name} (${s.topper.marks})` : '—'}</td></tr>
            ))}
          </Table>
        </Card>
        <Card className="flex-[1_1_280px]" title="Toppers">
          {an.data?.toppers.map((t) => <div key={t.name + t.rank} className="flex justify-between border-b border-line-soft py-2 last:border-0"><span>{t.rank}. {t.name}</span><b>{t.percent}%</b></div>)}
        </Card>
      </div>
      {sectionId && (
        <Card pad={false} title="Class results">
          {res.isLoading ? <Spinner /> : (
            <Table head={['Rank', 'Student', 'Total', '%', 'Grade', 'Result', '']}>
              {res.data?.results.map((r) => (
                <tr key={r.studentId}>
                  <td>{r.rank}</td><td className="font-medium">{r.name}</td><td>{r.total} / {r.max}</td><td>{r.percent}%</td><td>{r.grade}</td>
                  <td>{r.passed ? <Badge tone="ok">Pass</Badge> : <Badge tone="bad">Support</Badge>}</td>
                  <td><Button size="sm" onClick={() => openFile(`/api/exams/${examId}/report-card/${r.studentId}`)}>Report card</Button></td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </>
  );
}
