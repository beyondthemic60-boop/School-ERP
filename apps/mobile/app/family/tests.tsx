import { formatDate } from '@erp/shared';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Detail } from '@/components/detail';
import { Badge, Button, Card, Empty, Loading, Row, T } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { useAction, useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Quiz { id: string; title: string; subject: string; dueDate: string | null; questions: { q: string; options: string[] }[]; score: number | null; total: number | null }

export default function Tests() {
  const { child } = useFamily();
  const q = useGet<Quiz[]>(child ? `/api/exams/quizzes/for/${child.student.id}` : null);
  const [active, setActive] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const submit = useAction<{ studentId: string; answers: number[] }, { score: number; total: number }>('POST', () => `/api/exams/quizzes/${active!.id}/attempt`, {
    invalidate: ['/api/exams/quizzes'],
    onSuccess: (r) => {
      Alert.alert('Test submitted', `Score: ${r.score} / ${r.total}`);
      setActive(null);
    },
  });
  if (active) {
    return (
      <Detail title={active.title} subtitle={active.subject}>
        {active.questions.map((qq, i) => (
          <Card key={i} style={{ gap: 8 }}>
            <T weight="600">{i + 1}. {qq.q}</T>
            {qq.options.map((o, j) => (
              <Pressable key={j} accessibilityRole="radio" accessibilityState={{ checked: answers[i] === j }} onPress={() => { const a = [...answers]; a[i] = j; setAnswers(a); }} style={{ padding: 12, borderRadius: 10, borderWidth: answers[i] === j ? 2 : 1, borderColor: answers[i] === j ? C.accent : C.line, backgroundColor: answers[i] === j ? C.accentSoft : C.white }}>
                <T>{o}</T>
              </Pressable>
            ))}
          </Card>
        ))}
        <Button title="Submit test" disabled={answers.filter((a) => a !== undefined).length !== active.questions.length} loading={submit.isPending} onPress={() => submit.mutate({ studentId: child!.student.id, answers })} />
        <Button variant="secondary" title="Cancel" onPress={() => setActive(null)} />
      </Detail>
    );
  }
  return (
    <Detail title="Online tests" subtitle={child?.student.name}>
      {q.isLoading ? <Loading /> : !q.data?.length ? <Empty text="No tests right now." /> : q.data.map((t) => (
        <Card key={t.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}><T weight="700">{t.title}</T><T muted size={13}>{t.subject}{t.dueDate ? ` · due ${formatDate(t.dueDate)}` : ''} · {t.questions.length} questions</T></View>
            {t.score !== null ? <Badge label={`${t.score} / ${t.total}`} tone="ok" /> : <Button small title="Start" onPress={() => { setAnswers([]); setActive(t); }} />}
          </Row>
        </Card>
      ))}
    </Detail>
  );
}
