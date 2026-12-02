import { formatDate } from '@erp/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Badge, Card, Divider, Empty, Input, Loading, Row, Screen, T } from '@/components/ui';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

export default function StaffMessages() {
  const [tab, setTab] = useState<'chats' | 'notices' | 'alerts'>('chats');
  const [q, setQ] = useState('');
  const threads = useGet<{ studentId: string; studentName: string; lastAt: string; lastBody: string; unread: number }[]>('/api/communication/threads', { refetchInterval: 20_000 });
  const students = useGet<{ id: string; label: string }[]>(q.length > 1 ? '/api/r/students/options' : null);
  const notices = useGet<{ id: string; title: string; body: string; publishedAt: string; readCount: number }[]>(tab === 'notices' ? '/api/communication/notices' : null);
  const inbox = useGet<{ items: { id: string; title: string; body: string; sentAt: string; readAt: string | null }[] }>(tab === 'alerts' ? '/api/communication/inbox' : null);
  const matches = (students.data ?? []).filter((s) => s.label.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  return (
    <Screen refreshing={threads.isRefetching} onRefresh={() => { threads.refetch(); notices.refetch(); inbox.refetch(); }}>
      <T size={22} weight="700">Messages</T>
      <Row>
        {(['chats', 'notices', 'alerts'] as const).map((t) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => setTab(t)} style={{ paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: tab === t ? C.accent : 'transparent' }}>
            <T weight={tab === t ? '600' : '400'} style={{ color: tab === t ? C.accentInk : C.muted, textTransform: 'capitalize' }}>{t === 'chats' ? 'Parent chats' : t}</T>
          </Pressable>
        ))}
      </Row>
      {tab === 'chats' && (
        <>
          <Input placeholder="New chat: search a student" value={q} onChangeText={setQ} />
          {matches.map((m) => (
            <Pressable key={m.id} onPress={() => { setQ(''); router.push({ pathname: '/staff/parent-chat', params: { studentId: m.id, name: m.label } }); }}><T style={{ paddingVertical: 6, color: C.accentInk }}>{m.label}</T></Pressable>
          ))}
          <Card style={{ paddingVertical: 4 }}>
            {threads.isLoading ? <Loading /> : threads.data?.length ? threads.data.map((t, i) => (
              <View key={t.studentId}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => router.push({ pathname: '/staff/parent-chat', params: { studentId: t.studentId, name: t.studentName } })}>
                  <Row style={{ paddingVertical: 12 }}>
                    <View style={{ flex: 1 }}><T weight="600">{t.studentName}&apos;s parent</T><T muted size={13} numberOfLines={1}>{t.lastBody}</T></View>
                    {t.unread > 0 && <Badge label={String(t.unread)} tone="accent" />}
                  </Row>
                </Pressable>
              </View>
            )) : <Empty text="No conversations yet." />}
          </Card>
        </>
      )}
      {tab === 'notices' && notices.data?.map((n) => (
        <Card key={n.id}><Row style={{ justifyContent: 'space-between' }}><T weight="700" style={{ flex: 1 }}>{n.title}</T><T muted size={12}>{formatDate(n.publishedAt)}</T></Row><T muted size={14}>{n.body}</T><T muted size={12} style={{ marginTop: 4 }}>Read by {n.readCount}</T></Card>
      ))}
      {tab === 'alerts' && inbox.data?.items.map((n) => (
        <Card key={n.id} style={!n.readAt ? { backgroundColor: C.accentSoft } : undefined}><T weight="600">{n.title}</T><T muted size={14}>{n.body}</T></Card>
      ))}
    </Screen>
  );
}
