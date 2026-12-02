'use client';
import { ENQUIRY_STAGES, ENQUIRY_STAGE_LABELS, formatDate, getResource, todayISO } from '@erp/shared';
import clsx from 'clsx';
import { useState } from 'react';
import { ResourceForm } from '@/components/resource';
import { Button, Card, Field, Input, Modal, PageHeader, Select, Spinner } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

interface Enquiry {
  id: string;
  childName: string;
  parentName: string;
  phone: string;
  email: string | null;
  classId: string;
  className: string;
  source: string | null;
  stage: (typeof ENQUIRY_STAGES)[number];
  followUpOn: string | null;
  testScore: number | null;
  notes: string | null;
  createdAt: string;
  documents: number;
}
interface Board {
  columns: Record<string, Enquiry[]>;
  counts: { enquiries: number; applications: number; admitted: number; seatsLeft: number };
}

const NEXT: Record<string, string> = { new: 'contacted', contacted: 'visit_test', visit_test: 'offer' };

export default function AdmissionsPage() {
  const { can, school } = useAuth();
  const toast = useToast();
  const classes = useOptions('classes');
  const [classId, setClassId] = useState('');
  const board = useGet<Board>(`/api/admissions/pipeline${classId ? `?classId=${classId}` : ''}`);
  const [selected, setSelected] = useState<Enquiry | null>(null);
  const [adding, setAdding] = useState(false);
  const [admitting, setAdmitting] = useState<Enquiry | null>(null);
  const move = useAction<{ id: string; stage: string }>('PATCH', (b) => `/api/admissions/${b.id}/stage`, {
    invalidate: ['/api/admissions'],
    success: 'Moved',
    onSuccess: () => setSelected(null),
  });
  const formLink = typeof window !== 'undefined' ? `${window.location.origin}/apply/${school?.code}` : '';
  const today = todayISO();

  return (
    <>
      <PageHeader
        eyebrow="Admissions"
        title="Enquiry pipeline"
        actions={
          <>
            <Select aria-label="Grade" className="w-auto" value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">Grade: All</option>
              {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
            <Button onClick={() => { navigator.clipboard.writeText(formLink); toast.show('Form link copied — share it on your website or WhatsApp', 'ok'); }}>Copy form link</Button>
            {can('admissions:create') && <Button variant="primary" onClick={() => setAdding(true)}>+ Add enquiry</Button>}
          </>
        }
      />
      {board.data && (
        <div className="flex flex-wrap gap-6 text-[13px] text-muted">
          <span><b className="text-base text-ink">{board.data.counts.enquiries}</b> enquiries</span>
          <span><b className="text-base text-ink">{board.data.counts.applications}</b> applications</span>
          <span><b className="text-base text-ink">{board.data.counts.admitted}</b> admitted</span>
          <span><b className="text-base text-ink">{board.data.counts.seatsLeft}</b> seats left across grades</span>
        </div>
      )}
      {board.isLoading ? <Spinner /> : (
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-[1060px] grid-cols-5 gap-3.5">
            {ENQUIRY_STAGES.filter((s) => s !== 'rejected').map((stage) => (
              <section key={stage} aria-label={ENQUIRY_STAGE_LABELS[stage]} className="flex flex-col gap-2.5 rounded-xl bg-line-soft p-3">
                <div className="flex justify-between font-semibold"><span>{ENQUIRY_STAGE_LABELS[stage]}</span><span className="text-muted">{board.data?.columns[stage]?.length ?? 0}</span></div>
                {board.data?.columns[stage]?.slice(0, 30).map((e) => (
                  <button
                    key={e.id}
                    onClick={() => setSelected(e)}
                    className={clsx('rounded-[10px] bg-white p-3 text-left', selected?.id === e.id ? 'border-2 border-accent' : 'border border-line hover:border-field')}
                  >
                    <div className="font-semibold">{e.childName}</div>
                    <div className="mt-0.5 text-xs text-muted">{e.className} · {(e.source ?? '').replace('_', ' ')}</div>
                    <div className={clsx('mt-2 text-xs', e.followUpOn && e.followUpOn <= today && stage !== 'admitted' ? 'text-warn' : 'text-muted')}>
                      {stage === 'admitted' ? 'Admitted' : e.followUpOn ? `Follow up ${e.followUpOn === today ? 'today' : formatDate(e.followUpOn)}` : `Received ${formatDate(e.createdAt)}`}
                    </div>
                  </button>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
      {selected && (
        <Card>
          <div className="flex flex-wrap gap-6">
            <div className="flex-[1_1_260px]">
              <div className="text-xs text-muted">Selected enquiry</div>
              <div className="mt-1 text-lg font-bold">{selected.childName} · {selected.className}</div>
              <div className="mt-1 text-[13px] text-muted">Parent: {selected.parentName} · {selected.phone}{selected.email && ` · ${selected.email}`}</div>
              {selected.notes && <div className="mt-2 text-[13px]">{selected.notes}</div>}
            </div>
            <div className="flex-[1_1_220px] text-[13px]">
              <div className="font-semibold">Details</div>
              <div className="mt-1.5 flex flex-col gap-1 text-muted">
                <span>Stage: {ENQUIRY_STAGE_LABELS[selected.stage]}</span>
                <span>Test score: {selected.testScore ?? '—'}</span>
                <span>Documents: {selected.documents}</span>
              </div>
            </div>
            {can('admissions:edit') && selected.stage !== 'admitted' && (
              <div className="flex flex-[1_1_220px] flex-col gap-2">
                {NEXT[selected.stage] && <Button loading={move.isPending} onClick={() => move.mutate({ id: selected.id, stage: NEXT[selected.stage]! })}>Move to {ENQUIRY_STAGE_LABELS[NEXT[selected.stage] as keyof typeof ENQUIRY_STAGE_LABELS]}</Button>}
                <Button variant="primary" onClick={() => setAdmitting(selected)}>Admit student</Button>
                <Button variant="danger" onClick={() => move.mutate({ id: selected.id, stage: 'rejected' })}>Mark not joining</Button>
              </div>
            )}
          </div>
        </Card>
      )}
      {adding && <ResourceForm def={getResource('enquiries')!} row={null} defaults={{ stage: 'new', source: 'walk_in' }} onClose={() => { setAdding(false); board.refetch(); }} />}
      {admitting && <AdmitModal enquiry={admitting} onClose={() => { setAdmitting(null); setSelected(null); }} />}
    </>
  );
}

function AdmitModal({ enquiry, onClose }: { enquiry: Enquiry; onClose: () => void }) {
  const sections = useOptions('sections');
  const classes = useOptions('classes');
  const className = classes.data?.find((c) => c.id === enquiry.classId)?.label ?? '';
  const options = (sections.data ?? []).filter((s) => s.label.startsWith(`${className} `));
  const [v, setV] = useState({ sectionId: '', admissionNo: `${new Date().getFullYear()}-`, gender: '', relation: 'father' });
  const admit = useAction<object, { feeLines: number }>('POST', `/api/admissions/${enquiry.id}/admit`, {
    invalidate: ['/api/admissions', '/api/students', '/api/dashboard'],
    success: (r) => `${enquiry.childName} admitted${r.feeLines ? ` · ${r.feeLines} fee items created` : ''} · parent invited to the app`,
    onSuccess: onClose,
  });
  return (
    <Modal open onClose={onClose} title={`Admit ${enquiry.childName}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={admit.isPending} disabled={!v.sectionId || !v.admissionNo} onClick={() => admit.mutate({ ...v, gender: v.gender || undefined })}>Admit</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Section *"><Select value={v.sectionId} onChange={(e) => setV({ ...v, sectionId: e.target.value })}><option value="">Choose…</option>{options.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="Admission no. *"><Input value={v.admissionNo} onChange={(e) => setV({ ...v, admissionNo: e.target.value })} /></Field>
        <Field label="Gender"><Select value={v.gender} onChange={(e) => setV({ ...v, gender: e.target.value })}><option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select></Field>
        <Field label={`${enquiry.parentName} is the`}><Select value={v.relation} onChange={(e) => setV({ ...v, relation: e.target.value })}><option value="father">Father</option><option value="mother">Mother</option><option value="guardian">Guardian</option></Select></Field>
      </div>
      <p className="mt-4 text-[13px] text-muted">This creates the student record, applies this year&apos;s fee structure for {className}, and sends {enquiry.parentName} an SMS to sign in to the parent app.</p>
    </Modal>
  );
}
