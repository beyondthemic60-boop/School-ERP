'use client';
import { todayISO } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Table, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

interface Room { id: string; block: string; roomNo: string; capacity: number; occupied: number; kind: string | null; residents: { allocationId: string; studentId: string; name: string }[] }

export default function HostelPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'rooms' | 'register' | 'setup'>('rooms');
  const [allocate, setAllocate] = useState<Room | null>(null);
  const rooms = useGet<Room[]>('/api/ops/hostel/occupancy');
  const out = useGet<{ studentId: string; name: string; at: string; note: string | null }[]>(tab === 'register' ? '/api/ops/hostel/out-now' : null);
  const vacate = useAction<{ id: string }>('POST', (b) => `/api/ops/hostel/vacate/${b.id}`, { invalidate: ['/api/ops/hostel'], success: 'Room vacated' });
  const mv = useAction<{ studentId: string; kind: string }>('POST', '/api/ops/hostel/movement', { invalidate: ['/api/ops/hostel'], success: 'Logged · parent notified' });
  const residents = rooms.data?.flatMap((r) => r.residents.map((x) => ({ ...x, room: r.roomNo }))) ?? [];
  return (
    <>
      <PageHeader title="Hostel" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'rooms', label: 'Rooms' }, { id: 'register', label: 'In / out register' }, { id: 'setup', label: 'Room setup' }]} />
      {tab === 'rooms' && (rooms.isLoading ? <Spinner /> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {rooms.data?.map((r) => (
            <Card key={r.id} title={`${r.roomNo}`} action={<Badge tone={r.occupied >= r.capacity ? 'bad' : 'ok'}>{r.occupied} / {r.capacity}</Badge>}>
              <div className="mb-2 text-xs text-muted capitalize">Block {r.block} · {r.kind}</div>
              {r.residents.map((x) => (
                <div key={x.allocationId} className="flex items-center justify-between py-1.5 text-[13px]">
                  <span>{x.name}</span>
                  {can('hostel:edit') && <button className="text-xs text-muted hover:text-bad" onClick={() => confirm(`Vacate ${x.name}?`) && vacate.mutate({ id: x.allocationId })}>Vacate</button>}
                </div>
              ))}
              {r.occupied < r.capacity && can('hostel:create') && <Button size="sm" className="mt-2 w-full" onClick={() => setAllocate(r)}>Allot bed</Button>}
            </Card>
          ))}
        </div>
      ))}
      {tab === 'register' && (
        <div className="flex flex-wrap gap-4">
          <Card pad={false} className="flex-[1_1_360px]" title="Residents">
            <Table head={['Student', 'Room', '']}>
              {residents.map((x) => (
                <tr key={x.allocationId}>
                  <td>{x.name}</td><td>{x.room}</td>
                  <td className="text-right whitespace-nowrap"><Button size="sm" onClick={() => mv.mutate({ studentId: x.studentId, kind: 'out' })}>Check out</Button>{' '}<Button size="sm" onClick={() => mv.mutate({ studentId: x.studentId, kind: 'in' })}>Check in</Button></td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card pad={false} className="flex-[1_1_280px]" title="Out right now">
            <Table head={['Student', 'Since']} empty={!out.data?.length}>{out.data?.map((o) => <tr key={o.studentId}><td>{o.name}</td><td>{new Date(o.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td></tr>)}</Table>
          </Card>
        </div>
      )}
      {tab === 'setup' && <ResourceManager resource="hostelRooms" />}
      {allocate && <AllocateModal room={allocate} onClose={() => setAllocate(null)} />}
    </>
  );
}

function AllocateModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const students = useOptions('students');
  const [v, setV] = useState({ studentId: '', fromDate: todayISO() });
  const save = useAction('POST', '/api/ops/hostel/allocate', { invalidate: ['/api/ops/hostel'], success: 'Bed allotted', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Allot a bed in ${room.roomNo}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!v.studentId} onClick={() => save.mutate({ ...v, roomId: room.id })}>Allot</Button></>}>
      <div className="grid gap-4">
        <Field label="Student"><Select value={v.studentId} onChange={(e) => setV({ ...v, studentId: e.target.value })}><option value="">Choose…</option>{students.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="From"><Input type="date" value={v.fromDate} onChange={(e) => setV({ ...v, fromDate: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
