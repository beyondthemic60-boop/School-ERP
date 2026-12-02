'use client';
import { formatDate } from '@erp/shared';
import clsx from 'clsx';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ResourceManager } from '@/components/resource';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Table, Tabs, Textarea } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions } from '@/lib/hooks';

type Tab = 'notices' | 'chat' | 'calendar' | 'inbox';
interface Notice { id: string; title: string; body: string; audience: { type: string; ids?: string[] }; publishedAt: string; publishedBy: string | null; readCount: number }

export default function CommunicationPage() {
  return (
    <Suspense>
      <Communication />
    </Suspense>
  );
}

function Communication() {
  const sp = useSearchParams();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? 'notices');
  const [compose, setCompose] = useState(sp.get('compose') === '1');
  return (
    <>
      <PageHeader title="Communication" actions={can('communication:create') && <Button variant="primary" onClick={() => setCompose(true)}>+ New notice</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'notices', label: 'Notices' }, { id: 'chat', label: 'Parent messages' }, { id: 'calendar', label: 'Calendar' }, { id: 'inbox', label: 'My notifications' }]} />
      {tab === 'notices' && <Notices />}
      {tab === 'chat' && <Chat initialStudent={sp.get('student')} />}
      {tab === 'calendar' && <ResourceManager resource="events" />}
      {tab === 'inbox' && <Inbox />}
      {compose && <Compose onClose={() => setCompose(false)} />}
    </>
  );
}

function Notices() {
  const n = useGet<Notice[]>('/api/communication/notices');
  const [reads, setReads] = useState<string | null>(null);
  const audience = (a: Notice['audience']) => ({ all: 'Everyone', staff: 'All staff', parents: 'All parents', classes: `${a.ids?.length} class(es)`, sections: `${a.ids?.length} section(s)` })[a.type] ?? a.type;
  return (
    <Card pad={false}>
      {n.isLoading ? <Spinner /> : (
        <Table head={['Notice', 'To', 'Sent', 'Read by', '']} empty={!n.data?.length}>
          {n.data?.map((x) => (
            <tr key={x.id}>
              <td><div className="font-semibold">{x.title}</div><div className="line-clamp-1 text-muted">{x.body}</div></td>
              <td>{audience(x.audience)}</td>
              <td className="whitespace-nowrap">{formatDate(x.publishedAt)}<div className="text-xs text-muted">{x.publishedBy}</div></td>
              <td>{x.readCount}</td>
              <td className="text-right"><Button size="sm" onClick={() => setReads(x.id)}>Who read it</Button></td>
            </tr>
          ))}
        </Table>
      )}
      {reads && <Reads id={reads} onClose={() => setReads(null)} />}
    </Card>
  );
}

function Reads({ id, onClose }: { id: string; onClose: () => void }) {
  const r = useGet<{ total: number; read: { id: string; name: string }[]; unread: { id: string; name: string; phone: string | null }[] }>(`/api/communication/notices/${id}/reads`);
  return (
    <Modal open wide onClose={onClose} title={r.data ? `Read by ${r.data.read.length} of ${r.data.total}` : 'Read receipts'}>
      {r.isLoading ? <Spinner /> : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div><div className="mb-2 font-semibold text-ok">Read</div>{r.data?.read.map((p) => <div key={p.id} className="py-1 text-[13px]">{p.name}</div>)}</div>
          <div><div className="mb-2 font-semibold text-warn">Not read yet</div>{r.data?.unread.slice(0, 200).map((p) => <div key={p.id} className="py-1 text-[13px]">{p.name}</div>)}</div>
        </div>
      )}
    </Modal>
  );
}

function Compose({ onClose }: { onClose: () => void }) {
  const { can } = useAuth();
  const sections = useOptions('sections');
  const classes = useOptions('classes');
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const wide = can('communication:approve') || can('students:create');
  const [type, setType] = useState(wide ? 'all' : 'sections');
  const [ids, setIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sms, setSms] = useState(false);
  const send = useAction<object, { recipients: number }>('POST', '/api/communication/notices', { invalidate: ['/api/communication'], success: (r) => `Sent to ${r.recipients} people`, onSuccess: onClose });
  const pickList = type === 'classes' ? classes.data : type === 'sections' ? (wide ? sections.data : mine.data) : [];
  return (
    <Modal open wide onClose={onClose} title="New notice" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={send.isPending} disabled={!title || !body || ((type === 'classes' || type === 'sections') && !ids.length)} onClick={() => send.mutate({ title, body, sms, audience: type === 'classes' || type === 'sections' ? { type, ids } : { type } })}>Send</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Send to">
          <Select value={type} onChange={(e) => { setType(e.target.value); setIds([]); }}>
            {wide && <><option value="all">Everyone</option><option value="parents">All parents</option><option value="staff">All staff</option><option value="classes">Selected classes</option></>}
            <option value="sections">Selected sections</option>
          </Select>
        </Field>
        {pickList && pickList.length > 0 && (
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {pickList.map((o) => (
              <button key={o.id} onClick={() => setIds(ids.includes(o.id) ? ids.filter((x) => x !== o.id) : [...ids, o.id])} className={clsx('rounded-full border px-3 py-1 text-[13px]', ids.includes(o.id) ? 'border-accent bg-accent-soft text-accent-ink' : 'border-field')}>{o.label}</button>
            ))}
          </div>
        )}
        <Field label="Title"><Input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Message"><Textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={sms} onChange={(e) => setSms(e.target.checked)} /> Also send as SMS (for parents without the app; SMS charges apply)</label>
      </div>
    </Modal>
  );
}

function Chat({ initialStudent }: { initialStudent: string | null }) {
  const threads = useGet<{ studentId: string; studentName: string; lastAt: string; lastBody: string; unread: number }[]>('/api/communication/threads', { refetchInterval: 20_000 });
  const students = useOptions('students');
  const [studentId, setStudentId] = useState<string | null>(initialStudent);
  const [newSearch, setNewSearch] = useState('');
  const t = useGet<{ messages: { id: string; body: string; sentAt: string; fromName: string; mine: boolean }[] }>(studentId ? `/api/communication/threads/${studentId}` : null, { refetchInterval: 10_000 });
  const [text, setText] = useState('');
  const send = useAction<object>('POST', '/api/communication/messages', { invalidate: ['/api/communication/threads'], onSuccess: () => setText('') });
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [t.data]);
  const matches = newSearch.length > 1 ? (students.data ?? []).filter((s) => s.label.toLowerCase().includes(newSearch.toLowerCase())).slice(0, 6) : [];
  return (
    <div className="flex flex-wrap gap-4">
      <Card pad={false} className="flex-[1_1_280px]" title="Conversations">
        <div className="border-b border-line p-3">
          <Input placeholder="Start a chat: search student" value={newSearch} onChange={(e) => setNewSearch(e.target.value)} />
          {matches.map((m) => <button key={m.id} className="block w-full px-2 py-1.5 text-left text-[13px] hover:bg-canvas" onClick={() => { setStudentId(m.id); setNewSearch(''); }}>{m.label}</button>)}
        </div>
        {threads.data?.map((x) => (
          <button key={x.studentId} onClick={() => setStudentId(x.studentId)} className={clsx('flex w-full justify-between gap-2 border-b border-line-soft px-5 py-3 text-left', studentId === x.studentId ? 'bg-accent-soft' : 'hover:bg-canvas')}>
            <div className="min-w-0"><div className="font-semibold">{x.studentName}&apos;s parent</div><div className="truncate text-[13px] text-muted">{x.lastBody}</div></div>
            {x.unread > 0 && <Badge tone="accent">{x.unread}</Badge>}
          </button>
        ))}
        {!threads.data?.length && <Empty>No conversations yet.</Empty>}
      </Card>
      <Card className="flex-[2_1_420px]" title={studentId ? 'Conversation' : undefined}>
        {!studentId ? <Empty>Choose a conversation.</Empty> : (
          <div className="flex h-[480px] flex-col">
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
              {t.data?.messages.map((m) => (
                <div key={m.id} className={clsx('max-w-[80%] rounded-xl px-3 py-2', m.mine ? 'self-end bg-accent text-white' : 'self-start bg-line-soft')}>
                  {!m.mine && <div className="text-xs font-semibold">{m.fromName}</div>}
                  <div>{m.body}</div>
                  <div className={clsx('text-right text-[11px]', m.mine ? 'text-white/80' : 'text-muted')}>{new Date(m.sentAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
                </div>
              ))}
              <div ref={end} />
            </div>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate({ studentId, body: text.trim() }); }}>
              <Input aria-label="Message" placeholder="Write a message to the parent…" value={text} onChange={(e) => setText(e.target.value)} />
              <Button variant="primary" type="submit" loading={send.isPending}>Send</Button>
            </form>
          </div>
        )}
      </Card>
    </div>
  );
}

function Inbox() {
  const i = useGet<{ items: { id: string; title: string; body: string; sentAt: string; readAt: string | null }[] }>('/api/communication/inbox');
  const all = useAction('POST', '/api/communication/inbox/read-all', { invalidate: ['/api/communication/inbox'] });
  return (
    <Card pad={false} action={<Button size="sm" onClick={() => all.mutate(undefined)}>Mark all read</Button>} title="Notifications">
      {i.data?.items.map((n) => (
        <div key={n.id} className={clsx('border-b border-line-soft px-5 py-3', !n.readAt && 'bg-accent-soft/40')}>
          <div className="flex justify-between"><span className="font-semibold">{n.title}</span><span className="text-xs text-muted">{formatDate(n.sentAt)}</span></div>
          <div className="text-[13px] text-muted">{n.body}</div>
        </div>
      ))}
      {!i.data?.items.length && <Empty>No notifications.</Empty>}
    </Card>
  );
}
