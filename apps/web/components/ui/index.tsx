'use client';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

// ── Buttons ─────────────────────────────────────────────────
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; loading?: boolean };
export function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, ...p }: BtnProps) {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        size === 'md' ? 'h-10 px-4' : 'h-8 px-3 text-[13px]',
        variant === 'primary' && 'bg-accent font-semibold text-white hover:bg-accent-ink',
        variant === 'secondary' && 'border border-field bg-white hover:bg-canvas',
        variant === 'ghost' && 'text-accent-ink hover:bg-accent-soft',
        variant === 'danger' && 'border border-bad/30 bg-white text-bad hover:bg-bad-soft',
        className,
      )}
    >
      {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
}

// ── Layout ──────────────────────────────────────────────────
export function PageHeader({ title, eyebrow, count, actions }: { title: string; eyebrow?: string; count?: number | string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="text-[13px] text-muted">{eyebrow}</div>}
        <h1 className="mt-1 text-2xl font-bold">
          {title} {count !== undefined && <span className="text-sm font-medium text-muted">{count}</span>}
        </h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, action, children, className, pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={clsx('min-w-0 rounded-xl border border-line bg-white', pad && 'p-5', className)}>
      {(title || action) && (
        <div className={clsx('flex items-center justify-between gap-3', pad ? 'mb-3' : 'border-b border-line px-5 py-4')}>
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone, bar }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'bad' | 'ok' | 'warn'; bar?: number }) {
  return (
    <div className="rounded-xl border border-line bg-white p-[18px]">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={clsx('mt-1.5 text-[26px] font-bold', tone === 'bad' && 'text-bad', tone === 'ok' && 'text-ok', tone === 'warn' && 'text-warn')}>{value}</div>
      {bar !== undefined && (
        <div className="mt-2 h-1.5 rounded bg-[#e9ecf0]">
          <div className="h-1.5 rounded bg-accent" style={{ width: `${Math.min(100, Math.max(0, bar))}%` }} />
        </div>
      )}
      {sub && <div className="mt-1 text-[13px] text-muted">{sub}</div>}
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'ok' | 'warn' | 'bad' | 'neutral' | 'accent'; children: ReactNode }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        tone === 'ok' && 'bg-ok-soft text-ok',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'bad' && 'bg-bad-soft text-bad',
        tone === 'accent' && 'bg-accent-soft text-accent-ink',
        tone === 'neutral' && 'bg-line-soft text-muted',
      )}
    >
      {children}
    </span>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; hidden?: boolean }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
      {tabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={clsx('-mb-px border-b-2 px-3.5 py-2.5', value === t.id ? 'border-accent font-semibold text-accent-ink' : 'border-transparent text-muted hover:text-ink')}
          >
            {t.label}
          </button>
        ))}
    </div>
  );
}

// ── Forms ───────────────────────────────────────────────────
const fieldCls = 'h-10 rounded-lg border border-field bg-white px-3 text-ink placeholder:text-[#8a909c] disabled:bg-canvas';
const width = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full');

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('flex flex-col gap-1.5 text-[13px] text-muted', className)}>
      <span>{label}</span>
      {children}
      {hint && !error && <span className="text-xs">{hint}</span>}
      {error && <span className="text-xs text-bad">{error}</span>}
    </label>
  );
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(fieldCls, width(className), className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={clsx('w-full rounded-lg border border-field bg-white px-3 py-2 text-ink', className)} />
);
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={clsx(fieldCls, width(className), 'pr-8', className)}>
    {children}
  </select>
);

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="min-w-[200px] flex-1">
      <span className="sr-only">{placeholder}</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={clsx(fieldCls, 'w-full')} />
    </label>
  );
}

// ── Table ───────────────────────────────────────────────────
export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className="border-b border-line px-2.5 py-2.5 text-left font-medium whitespace-nowrap text-muted">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:border-b [&_td]:border-line-soft [&_td]:px-2.5 [&_td]:py-2.5">{children}</tbody>
      </table>
      {empty && <Empty>Nothing here yet.</Empty>}
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between px-4 py-3 text-[13px] text-muted">
      <span>
        {total === 0 ? 'No results' : `Showing ${(page - 1) * pageSize + 1}–${Math.min(total, page * pageSize)} of ${total.toLocaleString('en-IN')}`}
      </span>
      <div className="flex gap-1.5">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" disabled={page >= last} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="px-4 py-10 text-center text-[13px] text-muted">{children}</div>;
export const Spinner = () => (
  <div className="flex justify-center py-10" role="status" aria-label="Loading">
    <span className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
  </div>
);
export const Avatar = ({ size = 32 }: { size?: number }) => <span className="inline-block shrink-0 rounded-full bg-line" style={{ width: size, height: size }} aria-hidden />;

// ── Modal ───────────────────────────────────────────────────
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      className={clsx('m-auto w-[calc(100%-32px)] rounded-xl border border-line bg-white p-0 backdrop:bg-black/30', wide ? 'max-w-3xl' : 'max-w-lg')}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-base font-semibold">{title}</h2>
            <button aria-label="Close" onClick={onClose} className="rounded p-1 hover:bg-canvas">
              <X size={18} />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="flex flex-col gap-2.5 text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4">
          <span className="text-muted">{k}</span>
          <span className="text-right">{v}</span>
        </div>
      ))}
    </div>
  );
}
