import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const unauthorized = (msg = 'Please sign in') => new HttpError(401, msg);
export const forbidden = (msg = 'You do not have permission to do this') => new HttpError(403, msg);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);
export const conflict = (msg: string) => new HttpError(409, msg);

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest('Please check the highlighted fields', r.error.flatten());
  return r.data;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: 'Invalid input', details: err.flatten() });
    return;
  }
  const pgErr = err as { code?: string; detail?: string; cause?: { code?: string; detail?: string } };
  const code = pgErr.code ?? pgErr.cause?.code;
  if (code === '23505') {
    res.status(409).json({ error: 'This record already exists', details: pgErr.detail ?? pgErr.cause?.detail });
    return;
  }
  if (code === '23503') {
    res.status(409).json({ error: 'This record is linked to other records', details: pgErr.detail ?? pgErr.cause?.detail });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
}
