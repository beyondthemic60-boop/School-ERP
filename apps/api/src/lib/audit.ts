import type { Request } from 'express';
import { db, schema, type Tx } from '../db';

/** Append an audit entry. Pass the transaction when inside one so the log commits atomically. */
export async function audit(
  req: Request,
  action: 'create' | 'update' | 'delete' | 'approve' | 'reject' | 'payment' | 'publish' | 'lock' | 'login' | string,
  entity: string,
  entityId: string | null,
  before: unknown = null,
  after: unknown = null,
  tx: Tx | typeof db = db,
) {
  if (!req.user) return;
  await tx.insert(schema.auditLogs).values({
    schoolId: req.user.schoolId,
    userId: req.user.id,
    action,
    entity,
    entityId,
    before: before as object | null,
    after: after as object | null,
  });
}
