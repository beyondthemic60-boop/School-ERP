'use client';
/**
 * Generic list + create/edit form for any resource in the shared registry.
 * Used for master data across modules (classes, fee heads, vehicles, books…).
 */
import { formatDate, formatINR, getResource, type FieldDef, type Permission, type ResourceDef } from '@erp/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useGet, useOptions, type Option } from '@/lib/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, Pager, SearchInput, Select, Spinner, Table, Textarea } from './ui';

type Row = Record<string, unknown> & { id: string };

export function ResourceManager({
  resource,
  filters = {},
  title,
  rowActions,
  hideCreate,
  defaults = {},
}: {
  resource: string;
  filters?: Record<string, string>;
  title?: string;
  rowActions?: (row: Row) => ReactNode;
  hideCreate?: boolean;
  defaults?: Record<string, unknown>;
}) {
  const def = getResource(resource)!;
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(q ? { q } : {}), ...Object.fromEntries(Object.entries(filters).map(([k, v]) => [`f_${k}`, v])) });
  const list = useGet<{ items: Row[]; total: number; page: number; pageSize: number }>(`/api/r/${resource}?${qs}`);
  const cols = def.fields.filter((f) => f.list);
  const refs = useRefLabels(cols);
  const del = useAction<Row>('DELETE', (r) => `/api/r/${resource}/${r.id}`, { invalidate: [`/api/r/${resource}`], success: `${def.singular} deleted` });
  const perm = (a: string) => can(`${def.module}:${a}` as Permission);
  const searchable = def.fields.some((f) => f.search);

  return (
    <Card pad={false} title={title ?? def.label} action={!hideCreate && perm('create') && <Button variant="primary" size="sm" onClick={() => setEditing('new')}><Plus size={14} /> Add {def.singular.toLowerCase()}</Button>}>
      {searchable && (
        <div className="flex gap-2 border-b border-line p-4">
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={`Search ${def.label.toLowerCase()}`} />
        </div>
      )}
      {list.isLoading ? (
        <Spinner />
      ) : (
        <>
          <Table head={[...cols.map((c) => c.label), '']} empty={!list.data?.items.length}>
            {list.data?.items.map((r) => (
              <tr key={r.id}>
                {cols.map((c) => (
                  <td key={c.name}>{renderValue(c, r[c.name], refs)}</td>
                ))}
                <td className="text-right whitespace-nowrap">
                  {rowActions?.(r)}
                  {perm('edit') && (
                    <button aria-label={`Edit ${def.singular}`} className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink" onClick={() => setEditing(r)}>
                      <Pencil size={15} />
                    </button>
                  )}
                  {perm('delete') && (
                    <button
                      aria-label={`Delete ${def.singular}`}
                      className="rounded p-1.5 text-muted hover:bg-bad-soft hover:text-bad"
                      onClick={() => confirm(`Delete this ${def.singular.toLowerCase()}?`) && del.mutate(r)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {list.data && list.data.total > list.data.pageSize && <Pager page={page} pageSize={25} total={list.data.total} onPage={setPage} />}
        </>
      )}
      {editing && <ResourceForm def={def} row={editing === 'new' ? null : editing} defaults={{ ...filters, ...defaults }} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function useRefLabels(fields: FieldDef[]) {
  const refFields = fields.filter((f) => f.type === 'ref');
  const a = useOptions(refFields[0]?.ref ?? null);
  const b = useOptions(refFields[1]?.ref ?? null);
  const c = useOptions(refFields[2]?.ref ?? null);
  return useMemo(() => {
    const m: Record<string, Map<string, string>> = {};
    [a.data, b.data, c.data].forEach((opts, i) => {
      const f = refFields[i];
      if (f && opts) m[f.name] = new Map(opts.map((o) => [o.id, o.label]));
    });
    return m;
  }, [a.data, b.data, c.data, refFields]);
}

export function renderValue(f: FieldDef, v: unknown, refs: Record<string, Map<string, string>> = {}): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="text-muted">—</span>;
  switch (f.type) {
    case 'ref':
      return refs[f.name]?.get(String(v)) ?? '…';
    case 'money':
      return formatINR(Number(v));
    case 'date':
      return formatDate(String(v));
    case 'boolean':
      return v ? <Badge tone="ok">Yes</Badge> : <Badge>No</Badge>;
    case 'select':
      return <Badge tone={['approved', 'active', 'done', 'published', 'paid'].includes(String(v)) ? 'ok' : ['pending', 'due', 'entry', 'in_progress'].includes(String(v)) ? 'warn' : ['rejected', 'left'].includes(String(v)) ? 'bad' : 'neutral'}>{String(v).replace(/_/g, ' ')}</Badge>;
    case 'json':
      return Array.isArray(v) ? (v as unknown[]).map(String).slice(0, 3).join(', ') : '{…}';
    case 'time':
      return String(v).slice(0, 5);
    default:
      return String(v);
  }
}

export function ResourceForm({ def, row, defaults = {}, onClose, onSaved }: { def: ResourceDef; row: Row | null; defaults?: Record<string, unknown>; onClose: () => void; onSaved?: (r: Row) => void }) {
  const editable = def.fields.filter((f) => !f.readOnly);
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const v: Record<string, unknown> = {};
    for (const f of editable) {
      const raw = row ? row[f.name] : defaults[f.name];
      v[f.name] = f.type === 'json' && raw !== undefined && raw !== null ? JSON.stringify(raw, null, 1) : raw ?? (f.type === 'boolean' ? false : '');
    }
    return v;
  });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const save = useAction<Record<string, unknown>, Row>(row ? 'PATCH' : 'POST', row ? `/api/r/${def.key}/${row.id}` : `/api/r/${def.key}`, {
    invalidate: [`/api/r/${def.key}`],
    success: `${def.singular} saved`,
    onSuccess: (r) => {
      onSaved?.(r);
      onClose();
    },
  });

  const submit = () => {
    const body: Record<string, unknown> = {};
    const errs: Record<string, string[]> = {};
    for (const f of editable) {
      let v = values[f.name];
      if (f.type === 'json' && typeof v === 'string' && v.trim()) {
        try {
          v = JSON.parse(v);
        } catch {
          errs[f.name] = ['Must be valid JSON'];
        }
      }
      if (f.type === 'number' || f.type === 'money') v = v === '' ? null : Number(v);
      body[f.name] = v === '' ? null : v;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    save.mutate(body, {
      onError: (e) => {
        if (e instanceof ApiError) setErrors((e.details as { fieldErrors?: Record<string, string[]> })?.fieldErrors ?? {});
      },
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${row ? 'Edit' : 'Add'} ${def.singular.toLowerCase()}`}
      wide={editable.length > 6}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {editable.map((f) => (
          <FieldInput key={f.name} f={f} value={values[f.name]} error={errors[f.name]?.[0]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />
        ))}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function FieldInput({ f, value, error, onChange }: { f: FieldDef; value: unknown; error?: string; onChange: (v: unknown) => void }) {
  const opts = useOptions(f.type === 'ref' ? f.ref! : null);
  const label = f.required ? `${f.label} *` : f.label;
  const wide = f.type === 'textarea' || f.type === 'json';
  const common = { 'aria-invalid': !!error };
  let input: ReactNode;
  switch (f.type) {
    case 'textarea':
    case 'json':
      input = <Textarea {...common} rows={f.type === 'json' ? 4 : 3} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={f.type === 'json' ? 'font-mono text-xs' : ''} />;
      break;
    case 'boolean':
      return (
        <label className="flex items-center gap-2 self-end pb-2.5 text-[13px]">
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4" /> {f.label}
        </label>
      );
    case 'select':
      input = (
        <Select {...common} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {f.options!.map((o) => (
            <option key={o} value={o}>
              {o.replace(/_/g, ' ')}
            </option>
          ))}
        </Select>
      );
      break;
    case 'ref':
      input = (
        <Select {...common} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          <option value="">{opts.isLoading ? 'Loading…' : 'Choose…'}</option>
          {(opts.data ?? []).map((o: Option) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </Select>
      );
      break;
    default:
      input = (
        <Input
          {...common}
          type={{ number: 'number', money: 'number', date: 'date', time: 'time', email: 'email', phone: 'tel' }[f.type as string] ?? 'text'}
          step={f.type === 'money' ? '0.01' : undefined}
          min={f.min}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
  return (
    <Field label={label} error={error} hint={f.help} className={wide ? 'sm:col-span-2' : ''}>
      {input}
    </Field>
  );
}

export const EmptyNote = Empty;
