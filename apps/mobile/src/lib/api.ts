import type { AuthTokens } from '@erp/shared';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * API base URL. On a phone, "localhost" is the phone itself — set EXPO_PUBLIC_API_URL to your
 * computer's LAN address (e.g. http://192.168.1.20:4000) or your deployed API.
 */
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Constants.expoConfig?.extra?.apiUrl as string | undefined)?.replace('localhost', Platform.OS === 'android' ? '10.0.2.2' : 'localhost') ??
  'http://localhost:4000';

const KEY = 'schoolos.session';
let session: AuthTokens | null = null;
const listeners = new Set<(s: AuthTokens | null) => void>();

const store = {
  get: () => (Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.getItem(KEY) ?? null) : SecureStore.getItemAsync(KEY)),
  set: (v: string | null) =>
    Platform.OS === 'web'
      ? Promise.resolve(v ? globalThis.localStorage?.setItem(KEY, v) : globalThis.localStorage?.removeItem(KEY))
      : v
        ? SecureStore.setItemAsync(KEY, v)
        : SecureStore.deleteItemAsync(KEY),
};

export async function loadSession() {
  try {
    session = JSON.parse((await store.get()) ?? 'null');
  } catch {
    session = null;
  }
  return session;
}
export const getSession = () => session;
export async function setSession(s: AuthTokens | null) {
  session = s;
  await store.set(s ? JSON.stringify(s) : null);
  listeners.forEach((l) => l(s));
}
export function onSession(l: (s: AuthTokens | null) => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;
async function refresh() {
  if (!session) return false;
  refreshing ??= fetch(`${API_URL}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  })
    .then(async (r) => {
      if (!r.ok) {
        await setSession(null);
        return false;
      }
      await setSession(await r.json());
      return true;
    })
    .catch(() => false)
    .finally(() => (refreshing = null));
  return refreshing;
}

export async function api<T = unknown>(path: string, init: { method?: string; json?: unknown; body?: BodyInit } = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (session) headers.authorization = `Bearer ${session.accessToken}`;
  if (init.json !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: init.method ?? 'GET', headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body });
  } catch {
    throw new ApiError(0, 'No internet connection. Check your network and try again.');
  }
  if (res.status === 401 && retry && session && (await refresh())) return api<T>(path, init, false);
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (j as { error?: string }).error ?? 'Something went wrong');
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** URL for opening an authenticated PDF in the browser (receipt, report card, payslip). */
export const authedUrl = (path: string) => `${API_URL}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(session?.accessToken ?? '')}`;
