import { formatDate, todayISO } from '@erp/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Choice } from '@/components/choice';
import { Detail } from '@/components/detail';
import { Badge, Button, Card, Divider, Input, Row, T } from '@/components/ui';
import { useAction, useGet } from '@/lib/hooks';

export default function PostHomework() {
  const params = useLocalSearchParams<{ sectionId?: string }>();
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const subjects = useGet<{ id: string; label: string }[]>('/api/r/subjects/options');
  const recent = useGet<{ id: string; title: string; section: string; subject: string; dueDate: string; submitted: number; students: number; toReview: number }[]>('/api/academics/homework');
  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const [v, setV] = useState({ sectionId: params.sectionId ?? '', subjectId: '', title: '', description: '', dueDate: tomorrow });
  const post = useAction('POST', '/api/academics/homework', {
    invalidate: ['/api/academics'],
    onSuccess: () => {
      Alert.alert('Homework posted', 'Parents have been notified.');
      router.back();
    },
  });
  const valid = v.sectionId && v.subjectId && v.title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(v.dueDate) && v.dueDate >= todayISO();
  return (
    <Detail title="Post homework">
      <Card style={{ gap: 14 }}>
        <Choice label="Class" options={mine.data ?? []} value={v.sectionId} onChange={(sectionId) => setV({ ...v, sectionId })} />
        <Choice label="Subject" options={subjects.data ?? []} value={v.subjectId} onChange={(subjectId) => setV({ ...v, subjectId })} />
        <Input label="Title" placeholder="e.g. Exercise 6.2, Q1–Q10" value={v.title} onChangeText={(title) => setV({ ...v, title })} />
        <Input label="Instructions" multiline value={v.description} onChangeText={(description) => setV({ ...v, description })} />
        <Input label="Due date (YYYY-MM-DD)" value={v.dueDate} onChangeText={(dueDate) => setV({ ...v, dueDate })} />
        <Button title="Post and notify parents" disabled={!valid} loading={post.isPending} onPress={() => post.mutate({ ...v, description: v.description || null })} />
      </Card>
      <T weight="700">Recent homework</T>
      <Card style={{ paddingVertical: 4 }}>
        {recent.data?.slice(0, 8).map((h, i) => (
          <View key={h.id}>
            {i > 0 && <Divider />}
            <Row style={{ paddingVertical: 10, justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}><T weight="600">{h.title}</T><T muted size={13}>{h.section} · {h.subject} · due {formatDate(h.dueDate)}</T></View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}><T size={13}>{h.submitted}/{h.students}</T>{h.toReview > 0 && <Badge label={`${h.toReview} to check`} tone="warn" />}</View>
            </Row>
          </View>
        ))}
      </Card>
    </Detail>
  );
}
