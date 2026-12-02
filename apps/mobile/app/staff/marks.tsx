import { useEffect, useState } from 'react';
import { Alert, TextInput, View } from 'react-native';
import { Choice } from '@/components/choice';
import { Detail } from '@/components/detail';
import { Button, Card, Divider, Empty, Loading, Row, T } from '@/components/ui';
import { useAction, useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Sheet { editable: boolean; paper: { maxMarks: number }; students: { studentId: string; name: string; rollNo: number | null; marks: number | null; absent: boolean }[] }

export default function MarksEntry() {
  const exams = useGet<{ items: { id: string; name: string; status: string }[] }>('/api/r/exams?f_status=entry');
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const [examId, setExamId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [paperId, setPaperId] = useState('');
  useEffect(() => { if (!examId && exams.data?.items[0]) setExamId(exams.data.items[0].id); }, [exams.data, examId]);
  const papers = useGet<{ papers: { id: string; className: string; subject: string; maxMarks: number }[] }>(examId ? `/api/exams/${examId}/papers` : null);
  const sec = mine.data?.find((s) => s.id === sectionId);
  const forClass = papers.data?.papers.filter((p) => sec?.label.startsWith(`${p.className} `)) ?? [];
  const sheet = useGet<Sheet>(paperId && sectionId ? `/api/exams/marks-sheet?examSubjectId=${paperId}&sectionId=${sectionId}` : null);
  const [rows, setRows] = useState<Record<string, string>>({});
  useEffect(() => { if (sheet.data) setRows(Object.fromEntries(sheet.data.students.map((s) => [s.studentId, s.absent ? 'AB' : s.marks === null ? '' : String(s.marks)]))); }, [sheet.data]);
  const max = sheet.data?.paper.maxMarks ?? 100;
  const bad = Object.values(rows).some((v) => v !== '' && v.toUpperCase() !== 'AB' && !(Number(v) >= 0 && Number(v) <= max));
  const save = useAction('POST', '/api/exams/marks', { invalidate: ['/api/exams'], onSuccess: () => Alert.alert('Saved', 'Marks saved.') });

  return (
    <Detail title="Enter marks">
      {exams.isLoading ? <Loading /> : !exams.data?.items.length ? <Empty text="No exam is open for marks entry." /> : (
        <>
          <Choice label="Exam" options={exams.data.items.map((e) => ({ id: e.id, label: e.name }))} value={examId} onChange={(id) => { setExamId(id); setPaperId(''); }} />
          <Choice label="Class" options={mine.data ?? []} value={sectionId} onChange={(id) => { setSectionId(id); setPaperId(''); }} />
          {sectionId && <Choice label="Subject" options={forClass.map((p) => ({ id: p.id, label: `${p.subject} (/${p.maxMarks})` }))} value={paperId} onChange={setPaperId} />}
          {sectionId && !forClass.length && <Empty text="No papers for this class in this exam." />}
          {sheet.isLoading ? <Loading /> : sheet.data && (
            <>
              {!sheet.data.editable && <T style={{ color: C.warn }}>Marks entry is closed.</T>}
              <T muted size={13}>Type marks out of {max}. Type AB for absent.</T>
              <Card style={{ paddingVertical: 4 }}>
                {sheet.data.students.map((s, i) => {
                  const v = rows[s.studentId] ?? '';
                  const invalid = v !== '' && v.toUpperCase() !== 'AB' && !(Number(v) >= 0 && Number(v) <= max);
                  return (
                    <View key={s.studentId}>
                      {i > 0 && <Divider />}
                      <Row style={{ paddingVertical: 8 }}>
                        <T muted size={13} style={{ width: 24 }}>{s.rollNo}</T>
                        <T style={{ flex: 1 }}>{s.name}</T>
                        <TextInput accessibilityLabel={`Marks for ${s.name}`} editable={sheet.data!.editable} keyboardType="numbers-and-punctuation" value={v} onChangeText={(t) => setRows({ ...rows, [s.studentId]: t })} style={{ width: 72, height: 40, borderWidth: 1, borderColor: invalid ? C.bad : C.field, borderRadius: 8, textAlign: 'center', fontSize: 16, color: C.ink }} />
                      </Row>
                    </View>
                  );
                })}
              </Card>
              {sheet.data.editable && (
                <Button title="Save marks" disabled={bad} loading={save.isPending} onPress={() => save.mutate({ examSubjectId: paperId, sectionId, entries: Object.entries(rows).map(([studentId, v]) => ({ studentId, absent: v.toUpperCase() === 'AB', marks: v === '' || v.toUpperCase() === 'AB' ? null : Number(v) })) })} />
              )}
            </>
          )}
        </>
      )}
    </Detail>
  );
}
