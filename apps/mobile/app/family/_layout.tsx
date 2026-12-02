import { Redirect, Stack } from 'expo-router';
import { Loading } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { FamilyProvider } from '@/lib/family';

/** Family mode: a stack whose first screen is the tab bar; detail screens push on top. */
export default function FamilyLayout() {
  const { user, family, ready } = useAuth();
  if (!ready) return <Loading />; // wait for the stored session before deciding (deep links, notifications)
  if (!user) return <Redirect href="/login" />;
  if (!family) return <Redirect href="/staff" />;
  return (
    <FamilyProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F6F7F9' } }} />
    </FamilyProvider>
  );
}
