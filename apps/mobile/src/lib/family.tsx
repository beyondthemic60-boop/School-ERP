import type { ChildSummary } from '@erp/shared';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useGet } from './hooks';

interface Ctx {
  children: ChildSummary[];
  child: ChildSummary | null;
  setChildId: (id: string) => void;
  loading: boolean;
  refetch: () => void;
  refreshing: boolean;
}
const FamilyCtx = createContext<Ctx | null>(null);

/** Children linked to the signed-in parent, and which one is selected */
export function FamilyProvider({ children: node }: { children: ReactNode }) {
  const q = useGet<ChildSummary[]>('/api/family/children');
  const [id, setChildId] = useState<string | null>(null);
  useEffect(() => {
    if (!id && q.data?.[0]) setChildId(q.data[0].student.id);
  }, [q.data, id]);
  const child = q.data?.find((c) => c.student.id === id) ?? q.data?.[0] ?? null;
  return (
    <FamilyCtx.Provider value={{ children: q.data ?? [], child, setChildId, loading: q.isLoading, refetch: q.refetch, refreshing: q.isRefetching }}>
      {node}
    </FamilyCtx.Provider>
  );
}

export function useFamily() {
  const c = useContext(FamilyCtx);
  if (!c) throw new Error('useFamily outside provider');
  return c;
}
