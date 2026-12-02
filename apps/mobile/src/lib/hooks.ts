import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';
import { api } from './api';

export function useGet<T>(path: string | null, opts: { refetchInterval?: number } = {}) {
  return useQuery<T>({ queryKey: [path], queryFn: () => api<T>(path!), enabled: !!path, refetchInterval: opts.refetchInterval });
}

export function useAction<TBody = unknown, TRes = unknown>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string | ((b: TBody) => string),
  opts: { invalidate?: string[]; onSuccess?: (r: TRes) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation<TRes, Error, TBody>({
    mutationFn: (b) => api<TRes>(typeof path === 'function' ? path(b) : path, { method, json: b ?? {} }),
    onSuccess: (r) => {
      for (const p of opts.invalidate ?? []) qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? '').startsWith(p) });
      opts.onSuccess?.(r);
    },
    onError: (e) => Alert.alert('Could not save', e.message),
  });
}
