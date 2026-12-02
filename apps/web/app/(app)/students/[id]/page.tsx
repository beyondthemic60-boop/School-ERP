'use client';
import { getResource } from '@erp/shared';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ResourceForm } from '@/components/resource';
import { StudentPanel, type Profile } from '@/components/student-panel';
import { Button, Card, Field, Input, Modal, PageHeader, Select, Table } from '@/components/ui';
import { openFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useGet } from '@/lib/hooks';

export default function StudentPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const p = useGet<Profile & { student: Record<string, unknown> & { id: string } }>(`/api/students/${id}/profile`);
  const [editing, setEditing] = useState(false);
  const [addingGuardian, setAddingGuardian] = useState(false);
  if (!p.data) return null;
  const s = p.data.student;
  return (
    <>
      <PageHeader
        eyebrow="Students"
        title={`${s.firstName} ${s.lastName ?? ''}`}
        actions={
          <>
            {(['bonafide', 'character', 'transfer', 'id_card'] as const).map((k) => (
              <Button key={k} onClick={() => openFile(`/api/students/${id}/certificate/${k}`)}>
                {k === 'id_card' ? 'ID card' : `${k[0]!.toUpperCase()}${k.slice(1)} certificate`}
              </Button>
            ))}
            {can('students:edit') && (
              <Button variant="primary" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex-[1_1_340px]">
          <StudentPanel id={id} />
        </div>
        <div className="flex flex-[2_1_480px] flex-col gap-5">
          <Card title="Guardians" action={can('students:edit') && <Button size="sm" onClick={() => setAddingGuardian(true)}>+ Add guardian</Button>}>
            <Table head={['Name', 'Relation', 'Mobile', 'Email', 'App']}>
              {p.data.guardians.map((g) => (
                <tr key={g.id}>
                  <td className="font-medium">{g.name}{g.isPrimary && <span className="ml-1 text-xs text-muted">(primary)</span>}</td>
                  <td className="capitalize">{g.relation ?? '—'}</td>
                  <td>{g.phone}</td>
                  <td>{g.email ?? '—'}</td>
                  <td>{g.hasApp ? 'Yes' : 'SMS only'}</td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Fee history">
            <Table head={['Item', 'Due', 'Amount', 'Paid', 'Status']}>
              {p.data.fees.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.title}</td>
                  <td>{l.dueDate}</td>
                  <td>₹{Number(l.amount).toLocaleString('en-IN')}</td>
                  <td>₹{Number(l.paid).toLocaleString('en-IN')}</td>
                  <td className="capitalize">{l.status}</td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      </div>
      {editing && <ResourceForm def={getResource('students')!} row={s} onClose={() => { setEditing(false); p.refetch(); }} />}
      {addingGuardian && <GuardianModal studentId={id} onClose={() => setAddingGuardian(false)} />}
    </>
  );
}

function GuardianModal({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const [v, setV] = useState({ name: '', phone: '', email: '', relation: 'mother', isPrimary: false });
  const save = useAction('POST', `/api/students/${studentId}/guardians`, { invalidate: [`/api/students/${studentId}`], success: 'Guardian added — they can now sign in to the app', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Add guardian" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate({ ...v, email: v.email || null })}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name *"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Relation"><Select value={v.relation} onChange={(e) => setV({ ...v, relation: e.target.value })}><option value="father">Father</option><option value="mother">Mother</option><option value="guardian">Guardian</option></Select></Field>
        <Field label="Mobile *" hint="Used to sign in to the parent app"><Input type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
