'use client';
import { WEEKDAYS, todayISO } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

interface Slot { id: string; day: number; periodId: string; periodNo: number; subjectId: string; subject: string; teacherId: string; teacher: string; section: string }
interface Period { id: string; number: number; startTime: string; endTime: string }

export default function TimetablePage() {
  const { can, user } = useAuth();
  const [tab, setTab] = useState<'class' | 'teacher' | 'periods'>('class');
  const sections = useOptions('sections');
  const staff = useOptions('staff');
  const [sectionId, setSectionId] = useState('');
  const [teacherId, setTeacherId] = useState(user?.staffId ?? '');
  const sid = sectionId || sections.data?.find((s) => s.label === 'Grade 8 B')?.id || sections.data?.[0]?.id;
  const periods = useGet<Period[]>('/api/timetable/periods');
  const grid = useGet<{ slots: Slot[] }>(tab === 'class' && sid ? `/api/timetable/section/${sid}` : tab === 'teacher' && teacherId ? `/api/timetable/teacher/${teacherId}` : null);
  const [edit, setEdit] = useState<{ day: number; period: Period; slot?: Slot } | null>(null);
  const editable = tab === 'class' && can('timetable:edit');

  return (
    <>
      <PageHeader title="Timetable" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'class', label: 'By class' }, { id: 'teacher', label: 'By teacher' }, { id: 'periods', label: 'Periods', hidden: !can('timetable:edit') }]} />
      {tab === 'periods' ? <ResourceManager resource="periods" /> : (
        <Card pad={false} title={
          tab === 'class' ? (
            <Select aria-label="Class" className="h-9 w-auto" value={sid ?? ''} onChange={(e) => setSectionId(e.target.value)}>{sections.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
          ) : (
            <Select aria-label="Teacher" className="h-9 w-auto" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}><option value="">Choose a teacher</option>{staff.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
          )
        } action={<Button size="sm" onClick={() => window.print()}>Print</Button>}>
          {grid.isLoading || periods.isLoading ? <Spinner /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th className="w-24 border-b border-line p-2.5 text-left font-medium text-muted">Period</th>
                    {WEEKDAYS.map((d) => <th key={d} className="border-b border-line p-2.5 text-left font-medium text-muted">{d}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {periods.data?.map((p) => (
                    <tr key={p.id}>
                      <td className="border-b border-line-soft p-2.5 align-top"><div className="font-semibold">{p.number}</div><div className="text-xs text-muted">{p.startTime.slice(0, 5)}–{p.endTime.slice(0, 5)}</div></td>
                      {WEEKDAYS.map((_, i) => {
                        const slot = grid.data?.slots.find((s) => s.day === i + 1 && s.periodId === p.id);
                        const cell = slot ? (
                          <>
                            <div className="font-semibold">{slot.subject}</div>
                            <div className="text-xs text-muted">{tab === 'class' ? slot.teacher : slot.section}</div>
                          </>
                        ) : <span className="text-muted">{editable ? '+ Add' : '—'}</span>;
                        return (
                          <td key={i} className="border-b border-l border-line-soft p-1.5 align-top">
                            {editable ? <button onClick={() => setEdit({ day: i + 1, period: p, slot })} className="h-full min-h-[44px] w-full rounded-md p-1.5 text-left hover:bg-accent-soft">{cell}</button> : <div className="p-1.5">{cell}</div>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {edit && sid && <SlotModal sectionId={sid} {...edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function SlotModal({ sectionId, day, period, slot, onClose }: { sectionId: string; day: number; period: Period; slot?: Slot; onClose: () => void }) {
  const subjects = useOptions('subjects');
  const staff = useOptions('staff');
  const [v, setV] = useState({ subjectId: slot?.subjectId ?? '', teacherId: slot?.teacherId ?? '' });
  const [subDate, setSubDate] = useState(todayISO());
  const [subTeacher, setSubTeacher] = useState('');
  const free = useGet<{ id: string; name: string }[]>(slot ? `/api/timetable/substitutions/suggest?slotId=${slot.id}&date=${subDate}` : null);
  const save = useAction('PUT', '/api/timetable/slots', { invalidate: ['/api/timetable'], success: 'Timetable updated', onSuccess: onClose });
  const del = useAction('DELETE', `/api/timetable/slots/${slot?.id}`, { invalidate: ['/api/timetable'], success: 'Removed', onSuccess: onClose });
  const sub = useAction('POST', '/api/timetable/substitutions', { success: 'Substitute assigned and notified', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`${WEEKDAYS[day - 1]} · period ${period.number}`} footer={
      <>
        {slot && <Button variant="danger" onClick={() => del.mutate(undefined)}>Remove</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={save.isPending} disabled={!v.subjectId || !v.teacherId} onClick={() => save.mutate({ sectionId, day, periodId: period.id, ...v })}>Save</Button>
      </>
    }>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Subject"><Select value={v.subjectId} onChange={(e) => setV({ ...v, subjectId: e.target.value })}><option value="">Choose…</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="Teacher" hint="Clashes with other classes are blocked"><Select value={v.teacherId} onChange={(e) => setV({ ...v, teacherId: e.target.value })}><option value="">Choose…</option>{staff.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
      </div>
      {slot && (
        <div className="mt-5 border-t border-line pt-4">
          <div className="mb-2 font-semibold">Substitution</div>
          <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-end">
            <Field label="Date"><Input type="date" value={subDate} onChange={(e) => setSubDate(e.target.value)} /></Field>
            <Field label="Free teachers"><Select value={subTeacher} onChange={(e) => setSubTeacher(e.target.value)}><option value="">{free.data?.length ? 'Choose…' : 'No one free'}</option>{free.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
            <Button disabled={!subTeacher} loading={sub.isPending} onClick={() => sub.mutate({ slotId: slot.id, date: subDate, substituteTeacherId: subTeacher })}>Assign</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
