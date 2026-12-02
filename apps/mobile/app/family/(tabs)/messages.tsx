import { formatDate } from '@erp/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Badge, Button, Card, Empty, Loading, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { useAction, useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Notice { id: string; title: string; body: string; publishedAt: string; publishedBy: string | null; read: boolean }

export default function Messages() {
  const [tab, setTab] = useState<'notices' | 'inbox'>('notices');
  const { child } = useFamily();
  const notices = useGet<Notice[]>('/api/communication/notices');
  const inbox = useGet<{ items: { id: string; title: string; body: string; sentAt: string; readAt: string | null }[] }>(tab === 'inbox' ? '/api/communication/inbox' : null);
  const readAll = useAction('POST', '/api/communication/inbox/read-all', { invalidate: ['/api/communication/inbox'] });
  const unread = notices.data?.filter((n) => !n.read).length ?? 0;
  return (
    <Screen refreshing={notices.isRefetching} onRefresh={() => { notices.refetch(); inbox.refetch(); }}>
      <T size={22} weight="700">Messages</T>
      <Row>
        {([['notices', `Notices${unread ? ` (${unread})` : ''}`], ['inbox', 'Alerts']] as const).map(([id, label]) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={{ paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: tab === id ? C.accent : 'transparent' }}>
            <T weight={tab === id ? '600' : '400'} style={{ color: tab === id ? C.accentInk : C.muted }}>{label}</T>
          </Pressable>
        ))}
      </Row>
      {child && <Button variant="secondary" title="Message the class teacher" onPress={() => router.push('/family/chat')} />}
      {tab === 'notices' && (notices.isLoading ? <Loading /> : (
        <>
          {notices.data?.map((n) => (
            <Pressable key={n.id} onPress={() => !n.read && api(`/api/communication/notices/${n.id}/read`, { method: 'POST' }).then(() => notices.refetch())}>
              <Card style={!n.read ? { borderColor: C.accent } : undefined}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T muted size={12}>{n.publishedBy ?? 'School'}</T>
                  <T muted size={12}>{formatDate(n.publishedAt)}</T>
                </Row>
                <Row style={{ marginTop: 6 }}><T weight="700" style={{ flex: 1 }}>{n.title}</T>{!n.read && <Badge label="New" tone="accent" />}</Row>
                <T size={14} style={{ marginTop: 4, color: '#3D4350' }}>{n.body}</T>
              </Card>
            </Pressable>
          ))}
          {!notices.data?.length && <Empty text="No notices yet." />}
        </>
      ))}
      {tab === 'inbox' && (
        <>
          {inbox.data?.items.map((n) => (
            <Card key={n.id} style={!n.readAt ? { backgroundColor: C.accentSoft } : undefined}>
              <Row style={{ justifyContent: 'space-between' }}><T weight="600" style={{ flex: 1 }}>{n.title}</T><T muted size={12}>{formatDate(n.sentAt)}</T></Row>
              <T muted size={14}>{n.body}</T>
            </Card>
          ))}
          {!!inbox.data?.items.length && <Button variant="secondary" small title="Mark all read" onPress={() => readAll.mutate(undefined)} />}
          {!inbox.data?.items.length && <Empty text="No alerts." />}
        </>
      )}
      <View style={{ height: 8 }} />
    </Screen>
  );
}
