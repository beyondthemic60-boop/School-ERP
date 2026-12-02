/** Store mobile numbers in E.164 form; bare 10-digit numbers are Indian (+91). */
export function normalizePhone(p: string) {
  const d = p.replace(/\D/g, '');
  return d.length === 10 ? `+91${d}` : `+${d}`;
}
