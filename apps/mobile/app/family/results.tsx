import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';
import { Detail } from '@/components/detail';
import { Button, Card, Divider, Empty, Loading, Row, T } from '@/components/ui';
import { authedUrl } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Result { examId: string; exam: string; percent: number; grade: string; rank: number; subjects: { subject: string; max: number; marks: number | null; absent: boolean; grade: string | null }[] }

export default function Results() {
  const { child } = useFamily();
  const r = useGet<Result[]>(child ? `/api/exams/family/${child.student.id}` : null);
  return (
    <Detail title="Results" subtitle={child?.student.name}>
      {r.isLoading ? <Loading /> : !r.data?.length ? <Empty text="Results will appear here once published." /> : r.data.map((e) => (
        <Card key={e.examId}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="700">{e.exam}</T>
            <T weight="700" style={{ color: C.accentInk }}>{e.percent}% · {e.grade}</T>
          </Row>
          <T muted size={13}>Rank {e.rank} in class</T>
          <View style={{ marginTop: 10 }}>
            {e.subjects.map((s, i) => (
              <View key={s.subject}>
                {i > 0 && <Divider />}
                <Row style={{ justifyContent: 'space-between', paddingVertical: 8 }}>
                  <T size={14}>{s.subject}</T>
                  <T size={14}>{s.absent ? 'Absent' : s.marks === null ? '—' : `${s.marks} / ${s.max}`}  <T size={14} weight="600">{s.grade ?? ''}</T></T>
                </Row>
              </View>
            ))}
          </View>
          <Button small variant="secondary" title="Download report card" style={{ marginTop: 8 }} onPress={() => child && WebBrowser.openBrowserAsync(authedUrl(`/api/exams/${e.examId}/report-card/${child.student.id}`))} />
        </Card>
      ))}
    </Detail>
  );
}
