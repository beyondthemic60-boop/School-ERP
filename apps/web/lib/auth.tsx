'use client';
import { can, type AuthUser, type Permission } from '@erp/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getSession, setSession } from './api';

interface School {
  id: string;
  name: string;
  code: string;
  board: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  logoUrl: string | null;
}

interface Ctx {
  user: AuthUser | null;
  school: School | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (p: Permission) => boolean;
}

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [ready, setReady] = useState(false);
  const qc = useQueryClient();

  const load = useCallback(async () => {
    if (!getSession()) {
      setUser(null);
      setReady(true);
      return;
    }
    try {
      const r = await api<{ user: AuthUser; school: School }>('/api/auth/me');
      setUser(r.user);
      setSchool(r.school);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    load();
    const on = () => {
      if (!getSession()) setUser(null);
    };
    window.addEventListener('schoolos:session', on);
    return () => window.removeEventListener('schoolos:session', on);
  }, [load]);

  const login = async (email: string, password: string) => {
    const t = await api<Parameters<typeof setSession>[0]>('/api/auth/login', { method: 'POST', json: { email, password } });
    setSession(t);
    await load();
  };
  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSession(null);
    qc.clear();
    setUser(null);
  };

  return (
    <AuthCtx.Provider value={{ user, school, ready, login, logout, can: (p) => !!user && can(user.permissions, p) }}>{children}</AuthCtx.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
