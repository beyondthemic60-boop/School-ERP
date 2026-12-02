'use client';
import { formatINR } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Button, Card, Field, Modal, PageHeader, Select, Spinner, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

interface Route {
  id: string;
  name: string;
  annualFee: string | null;
  vehicle: string | null;
  driver: string | null;
  driverPhone: string | null;
  capacity: number | null;
  students: number;
  lastSeen: string | null;
  stops: { id: string; name: string; pickupTime: string | null; students: number }[];
}

export default function TransportPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'routes' | 'vehicles' | 'setup'>('routes');
  const [assign, setAssign] = useState(false);
  const o = useGet<Route[]>('/api/transport/overview', { refetchInterval: 30_000 });
  return (
    <>
      <PageHeader title="Transport" actions={can('transport:edit') && <Button variant="primary" onClick={() => setAssign(true)}>Assign student to stop</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'routes', label: 'Routes' }, { id: 'vehicles', label: 'Vehicles' }, { id: 'setup', label: 'Routes and stops setup' }]} />
      {tab === 'routes' && (o.isLoading ? <Spinner /> : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-4">
          {o.data?.map((r) => (
            <Card key={r.id} title={r.name} action={<span className="text-[13px] text-muted">{r.students}{r.capacity ? ` / ${r.capacity}` : ''} students</span>}>
              <div className="mb-3 text-[13px] text-muted">
                {r.vehicle ?? 'No vehicle'} · {r.driver ?? '—'} {r.driverPhone && `· ${r.driverPhone}`}
                <br />
                {r.annualFee && `${formatINR(Number(r.annualFee))} / year · `}
                {r.lastSeen ? `Last GPS ping ${new Date(r.lastSeen).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : 'No GPS ping today'}
              </div>
              <ol className="relative ml-2 border-l-2 border-line pl-4">
                {r.stops.map((s) => (
                  <li key={s.id} className="relative pb-3 last:pb-0">
                    <span className="absolute top-1 -left-[23px] h-3 w-3 rounded-full border-2 border-accent bg-white" />
                    <div className="flex justify-between"><span className="font-medium">{s.name}</span><span className="text-[13px] text-muted">{s.pickupTime?.slice(0, 5)} · {s.students}</span></div>
                  </li>
                ))}
              </ol>
            </Card>
          ))}
        </div>
      ))}
      {tab === 'vehicles' && <ResourceManager resource="vehicles" />}
      {tab === 'setup' && <div className="flex flex-col gap-5"><ResourceManager resource="routes" /><ResourceManager resource="stops" /></div>}
      {assign && <AssignModal onClose={() => setAssign(false)} />}
    </>
  );
}

function AssignModal({ onClose }: { onClose: () => void }) {
  const students = useOptions('students');
  const stops = useOptions('stops');
  const [v, setV] = useState({ studentId: '', stopId: '', addFee: true });
  const save = useAction('POST', '/api/transport/assign', { invalidate: ['/api/transport'], success: 'Assigned', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Assign student to a stop" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!v.studentId} onClick={() => save.mutate({ ...v, stopId: v.stopId || null })}>Save</Button></>}>
      <div className="grid gap-4">
        <Field label="Student"><Select value={v.studentId} onChange={(e) => setV({ ...v, studentId: e.target.value })}><option value="">Choose…</option>{students.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <Field label="Stop"><Select value={v.stopId} onChange={(e) => setV({ ...v, stopId: e.target.value })}><option value="">No transport</option>{stops.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={v.addFee} onChange={(e) => setV({ ...v, addFee: e.target.checked })} /> Add the route&apos;s annual transport fee to the student&apos;s fees</label>
      </div>
    </Modal>
  );
}
