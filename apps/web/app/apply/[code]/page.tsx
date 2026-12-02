'use client';
/** Public admission enquiry form — share /apply/<school code> on the school website or WhatsApp. */
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';
import { API_URL } from '@/lib/api';

export default function ApplyPage() {
  const { code } = useParams<{ code: string }>();
  const [info, setInfo] = useState<{ school: { name: string; address: string | null; phone: string | null }; classes: { id: string; name: string }[] } | null>(null);
  const [v, setV] = useState({ childName: '', dob: '', classId: '', parentName: '', phone: '', email: '', notes: '' });
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`${API_URL}/api/public/admissions/${code}`).then(async (r) => (r.ok ? setInfo(await r.json()) : setError('School not found')));
  }, [code]);

  return (
    <main className="flex min-h-screen justify-center bg-canvas p-6">
      <div className="w-full max-w-lg rounded-xl border border-line bg-white p-8">
        <h1 className="text-xl font-bold">{info?.school.name ?? 'Admissions'}</h1>
        <p className="mb-6 text-[13px] text-muted">Admission enquiry{info?.school.phone && ` · ${info.school.phone}`}</p>
        {done ? (
          <p className="rounded-lg bg-ok-soft p-4 font-medium text-ok">{done}</p>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              const r = await fetch(`${API_URL}/api/public/admissions`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ schoolCode: code, ...v, dob: v.dob || undefined, email: v.email || undefined, notes: v.notes || undefined }),
              });
              const j = await r.json();
              setBusy(false);
              if (r.ok) setDone(j.message);
              else setError(j.error ?? 'Please check the form');
            }}
          >
            <Field label="Child's full name *"><Input required value={v.childName} onChange={(e) => setV({ ...v, childName: e.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date of birth"><Input type="date" value={v.dob} onChange={(e) => setV({ ...v, dob: e.target.value })} /></Field>
              <Field label="Grade applying for *"><Select required value={v.classId} onChange={(e) => setV({ ...v, classId: e.target.value })}><option value="">Choose…</option>{info?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            </div>
            <Field label="Parent's name *"><Input required value={v.parentName} onChange={(e) => setV({ ...v, parentName: e.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Mobile *"><Input required type="tel" pattern="\+?[0-9]{10,13}" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
              <Field label="Email"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
            </div>
            <Field label="Anything we should know?"><Textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
            {error && <p className="text-[13px] text-bad">{error}</p>}
            <Button variant="primary" type="submit" loading={busy} className="h-11">Submit enquiry</Button>
          </form>
        )}
      </div>
    </main>
  );
}
