import { Redirect } from 'expo-router';
import { Loading } from '@/components/ui';
import { useAuth } from '@/lib/auth';

/** Staff mode or Family mode is chosen from the signed-in user's roles. */
export default function Index() {
  const { ready, user, family } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Redirect href="/login" />;
  return <Redirect href={family ? '/family' : '/staff'} />;
}
