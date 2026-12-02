'use client';
import { formatDate } from '@erp/shared';
import { useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Tabs } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

export default function InventoryPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'items' | 'low' | 'moves'>('items');
  const [move, setMove] = useState<'in' | 'out' | null>(null);
  const low = useGet<{ id: string; name: string; stock: number; reorderLevel: number | null; unit: string | null }[]>('/api/ops/inventory/low-stock');
  const moves = useGet<{ id: string; item: string; kind: string; qty: number; note: string | null; at: string }[]>(tab === 'moves' ? '/api/ops/inventory/moves' : null);
  return (
    <>
      <PageHeader title="Inventory" actions={can('inventory:create') && <><Button onClick={() => setMove('in')}>Stock in</Button><Button variant="primary" onClick={() => setMove('out')}>Issue stock</Button></>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'items', label: 'Items' }, { id: 'low', label: `Reorder${low.data?.length ? ` (${low.data.length})` : ''}` }, { id: 'moves', label: 'Stock movements' }]} />
      {tab === 'items' && <ResourceManager resource="items" />}
      {tab === 'low' && (
        <Card pad={false}><Table head={['Item', 'In stock', 'Reorder level']} empty={!low.data?.length}>{low.data?.map((i) => <tr key={i.id}><td className="font-medium">{i.name}</td><td className="font-semibold text-bad">{i.stock} {i.unit}</td><td>{i.reorderLevel}</td></tr>)}</Table></Card>
      )}
      {tab === 'moves' && (
        <Card pad={false}><Table head={['Date', 'Item', 'Movement', 'Note']} empty={!moves.data?.length}>{moves.data?.map((m) => <tr key={m.id}><td>{formatDate(m.at)}</td><td>{m.item}</td><td><Badge tone={m.kind === 'in' ? 'ok' : 'warn'}>{m.kind === 'in' ? '+' : '−'}{m.qty}</Badge></td><td className="text-muted">{m.note}</td></tr>)}</Table></Card>
      )}
      {move && <MoveModal kind={move} onClose={() => setMove(null)} />}
    </>
  );
}

function MoveModal({ kind, onClose }: { kind: 'in' | 'out'; onClose: () => void }) {
  const items = useOptions('items');
  const students = useOptions('students');
  const [v, setV] = useState({ itemId: '', qty: '1', note: '', studentId: '' });
  const save = useAction('POST', '/api/ops/inventory/move', { invalidate: ['/api/ops/inventory', '/api/r/items'], success: 'Stock updated', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={kind === 'in' ? 'Stock in' : 'Issue stock'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!v.itemId || Number(v.qty) < 1} onClick={() => save.mutate({ itemId: v.itemId, kind, qty: Number(v.qty), note: v.note || undefined, studentId: v.studentId || undefined })}>Save</Button></>}>
      <div className="grid gap-4">
        <Field label="Item"><Select value={v.itemId} onChange={(e) => setV({ ...v, itemId: e.target.value })}><option value="">Choose…</option>{items.data?.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</Select></Field>
        <Field label="Quantity"><Input type="number" min={1} value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} /></Field>
        {kind === 'out' && <Field label="Issued to student (optional)" hint="Priced items like uniforms are added to the student's fees"><Select value={v.studentId} onChange={(e) => setV({ ...v, studentId: e.target.value })}><option value="">—</option>{students.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>}
        <Field label="Note"><Input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder={kind === 'in' ? 'Supplier / bill no.' : 'Purpose'} /></Field>
      </div>
    </Modal>
  );
}
