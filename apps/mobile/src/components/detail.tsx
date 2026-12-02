import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/lib/theme';
import { Header } from './ui';

/** A pushed screen with a back button, title and scrolling content */
export function Detail({ title, subtitle, children, onRefresh, refreshing, right }: { title: string; subtitle?: string; children: ReactNode; onRefresh?: () => void; refreshing?: boolean; right?: ReactNode }) {
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.canvas }}>
      <Header title={title} subtitle={subtitle} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} right={right} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 40 }} refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
