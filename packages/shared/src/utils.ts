/** Indian-style currency formatting: 1234567 → ₹12,34,567 */
export function formatINR(amount: number | string, opts: { decimals?: boolean } = {}): string {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: opts.decimals ? 2 : 0,
    minimumFractionDigits: opts.decimals ? 2 : 0,
  }).format(Number.isFinite(n) ? n : 0);
}

/** Short lakh/crore form used on dashboards: 1840000 → ₹18.4L */
export function formatINRShort(amount: number): string {
  if (amount >= 1e7) return `₹${(amount / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (amount >= 1e5) return `₹${(amount / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  return formatINR(amount);
}

/** DD/MM/YYYY, the format Indian schools expect */
export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso) : iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayISO(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

export interface GradeBand {
  min: number;
  grade: string;
  point?: number;
}

/** Grade for a percentage from bands ordered highest first */
export function gradeFor(percent: number, bands: GradeBand[]): GradeBand | undefined {
  return [...bands].sort((a, b) => b.min - a.min).find((b) => percent >= b.min);
}

export const CBSE_BANDS: GradeBand[] = [
  { min: 91, grade: 'A1', point: 10 },
  { min: 81, grade: 'A2', point: 9 },
  { min: 71, grade: 'B1', point: 8 },
  { min: 61, grade: 'B2', point: 7 },
  { min: 51, grade: 'C1', point: 6 },
  { min: 41, grade: 'C2', point: 5 },
  { min: 33, grade: 'D', point: 4 },
  { min: 0, grade: 'E', point: 0 },
];

export function fullName(p: { firstName?: string | null; lastName?: string | null }): string {
  return [p.firstName, p.lastName].filter(Boolean).join(' ');
}
