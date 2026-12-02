import { can, isFamilyRole, type AuthTokens, type AuthUser, type Permission } from '@erp/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { api, getSession, loadSession, onSession, setSession } from './api';

interface Ctx {
  user: AuthUser | null;
  ready: boolean;
  family: boolean;
  signIn: (t: AuthTokens) => Promise<void>;
  signOut: () => Promise<void>;
  can: (p: Permission) => boolean;
}
const AuthCtx = createContext<Ctx | null>(null);

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
});

/** Ask for notification permission and send the Expo push token to the API. Needs an EAS project id. */
async function registerPush() {
  if (Platform.OS === 'web' || !Device.isDevice) return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return;
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return;
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'School updates', importance: Notifications.AndroidImportance.HIGH });
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await api('/api/auth/push-token', { method: 'POST', json: { token } }).catch(() => undefined);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);
  const qc = useQueryClient();

  useEffect(() => {
    (async () => {
      const s = await loadSession();
      if (s) {
        try {
          const r = await api<{ user: AuthUser }>('/api/auth/me');
          setUser(r.user);
          registerPush();
        } catch {
          await setSession(null);
        }
      }
      setReady(true);
    })();
    return onSession((s) => {
      if (!s) setUser(null);
    });
  }, []);

  const signIn = async (t: AuthTokens) => {
    await setSession(t);
    setUser(t.user);
    registerPush();
  };
  const signOut = async () => {
    if (getSession()) await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    await setSession(null);
    qc.clear();
    setUser(null);
  };
  const family = !!user && user.roles.every(isFamilyRole);
  return <AuthCtx.Provider value={{ user, ready, family, signIn, signOut, can: (p) => !!user && can(user.permissions, p) }}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error('useAuth outside provider');
  return c;
}
