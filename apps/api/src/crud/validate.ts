import type { FieldDef, ResourceDef } from '@erp/shared';
import { z, type ZodTypeAny } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:MM');

function fieldSchema(fd: FieldDef): ZodTypeAny {
  let s: ZodTypeAny;
  switch (fd.type) {
    case 'text':
    case 'textarea':
      s = z.string().trim().max(fd.type === 'text' ? 300 : 10000);
      if (fd.required) s = (s as z.ZodString).min(1, `${fd.label} is required`);
      break;
    case 'email':
      s = z.string().trim().email();
      break;
    case 'phone':
      s = z.string().trim().regex(/^\+?\d{10,13}$/, 'Enter a valid mobile number');
      break;
    case 'number': {
      let n = z.coerce.number();
      if (fd.min !== undefined) n = n.min(fd.min);
      if (fd.max !== undefined) n = n.max(fd.max);
      s = n;
      break;
    }
    case 'money': {
      let n = z.coerce.number().multipleOf(0.01);
      if (fd.min !== undefined) n = n.min(fd.min);
      // numeric columns take strings
      s = n.transform((v) => v.toFixed(2));
      break;
    }
    case 'date':
      s = isoDate;
      break;
    case 'time':
      s = time;
      break;
    case 'boolean':
      s = z.coerce.boolean();
      break;
    case 'select':
      s = z.enum(fd.options as [string, ...string[]]);
      break;
    case 'ref':
      s = z.string().uuid();
      break;
    case 'json':
      s = z.union([z.array(z.any()), z.record(z.any())]);
      break;
  }
  return fd.required ? s : s.nullish();
}

/** Zod object for create (required enforced) or update (all optional). Read-only fields are ignored. */
export function bodySchema(def: ResourceDef, mode: 'create' | 'update') {
  const shape: Record<string, ZodTypeAny> = {};
  for (const fd of def.fields) {
    if (fd.readOnly) continue;
    const s = fieldSchema(fd);
    shape[fd.name] = mode === 'update' ? s.optional() : s;
  }
  // empty strings from forms mean "no value"
  return z.preprocess((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) out[k] = v === '' ? null : v;
    return out;
  }, z.object(shape).strip());
}
