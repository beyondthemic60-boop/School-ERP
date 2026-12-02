import { router } from 'expo-router';
import { View } from 'react-native';
import { Badge, Button, Card, Empty, Loading, Row, Screen, T } from '@/components/ui';
import { useGet } from '@/lib/hooks';

interface MySection { id: string; label: string; students: number; markedAt: string | null; absent: number; isClassTeacher: boolean }

export default function Classes() {
  const s = useGet<MySection[]>('/api/attendance/my-sections');
  return (
    <Screen refreshing={s.isRefetching} onRefresh={s.refetch}>
      <T size={22} weight="700">My classes</T>
      {s.isLoading ? <Loading /> : !s.data?.length ? <Empty text="You are not assigned to any class yet." /> : s.data.map((c) => (
        <Card key={c.id} style={{ gap: 10 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <T weight="700">{c.label}</T>
              <T muted size={13}>{c.students} students{c.isClassTeacher ? ' · Class teacher' : ''}</T>
            </View>
            {c.markedAt ? <Badge label={`Marked · ${c.absent} absent`} tone="ok" /> : <Badge label="Not marked" tone="warn" />}
          </Row>
          <Row>
            <Button small variant={c.markedAt ? 'secondary' : 'primary'} title={c.markedAt ? 'Edit attendance' : 'Mark attendance'} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/staff/mark-attendance', params: { sectionId: c.id } })} />
            <Button small variant="secondary" title="Homework" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/staff/post-homework', params: { sectionId: c.id } })} />
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
