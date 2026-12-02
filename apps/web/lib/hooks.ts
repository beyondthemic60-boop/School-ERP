'use client';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from './api';
import { useToast } from '@/components/ui/toast';

/** GET with caching. Pass null to skip. */
export function useGet<T>(path: string | null, opts: { refetchInterval?: number } = {}) {
  return useQuery<T>({
    queryKey: [path],
    queryFn: () => api<T>(path!),
    enabled: !!path,
    refetchInterval: opts.refetchInterval,
  });
}

/** Mutation that toasts on success/error and refreshes queries whose path starts with any prefix. */
export function useAction<TBody = unknown, TRes = unknown>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string | ((b: TBody) => string),
  opts: { invalidate?: string[]; success?: string | ((r: TRes) => string); onSuccess?: (r: TRes) => void } = {},
) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation<TRes, Error, TBody>({
    mutationFn: (body) => api<TRes>(typeof path === 'function' ? path(body) : path, { method, json: method === 'DELETE' ? undefined : body ?? {} }),
    onSuccess: (r) => {
      for (const p of opts.invalidate ?? []) qc.invalidateQueries({ predicate: (q) => String((q.queryKey as QueryKey)[0] ?? '').startsWith(p) });
      if (opts.success) toast.show(typeof opts.success === 'function' ? opts.success(r) : opts.success, 'ok');
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.show(e.message, 'bad'),
  });
}

export interface Option {
  id: string;
  label: string;
}
export const useOptions = (resource: string | null) => useGet<Option[]>(resource ? `/api/r/${resource}/options` : null);
