import { todayISO } from '@erp/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Header, Loading, T } from '@/components/ui';
import { useAction, useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Sheet { session: { submittedAt: string } | null; students: { id: string; name: string; rollNo: number | null; status: string | null; onLeave: boolean }[] }

const NEXT: Record<string, string> = { P: 'A', A: 'L', L: 'P' };
const LOOK: Record<string, { label: string; bg: string; fg: string }> = {
  P: { label: 'Present', bg: C.okSoft, fg: C.ok },
  A: { label: 'Absent', bg: C.bad, fg: C.white },
  L: { label: 'Late', bg: C.warnSoft, fg: C.warn },
  H: { label: 'Half day', bg: C.accentSoft, fg: C.accentInk },
};

/** Mark attendance in under a minute: everyone starts Present, tap to cycle Absent → Late. */
export default function MarkAttendance() {
  const { sectionId } = useLocalSearchParams<{ sectionId: string }>();
  const date = todayISO();
  const mine = useGet<{ id: string; label: string }[]>('/api/attendance/my-sections');
  const sheet = useGet<Sheet>(sectionId ? `/api/attendance/sheet?sectionId=${sectionId}&date=${date}` : null);
  const [marks, setMarks] = useState<Record<string, string>>({});
  useEffect(() => {
    if (sheet.data) setMarks(Object.fromEntries(sheet.data.students.map((s) => [s.id, s.status ?? (s.onLeave ? 'A' : 'P')])));
  }, [sheet.data]);
  const counts = useMemo(() => Object.values(marks).reduce<Record<string, number>>((a, s) => ({ ...a, [s]: (a[s] ?? 0) + 1 }), {}), [marks]);
  const submit = useAction<object, { counts: Record<string, number>; parentsNotified: number }>('POST', '/api/attendance/mark', {
    invalidate: ['/api/attendance', '/api/dashboard'],
    onSuccess: (r) => {
      Alert.alert('Attendance saved', `${r.counts.P + r.counts.L + r.counts.H} present, ${r.counts.A} absent${r.parentsNotified ? `. ${r.parentsNotified} parents notified.` : '.'}`);
      router.back();
    },
  });
  const label = mine.data?.find((s) => s.id === sectionId)?.label ?? '';
  const total = sheet.data?.students.length ?? 0;
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.white }}>
      <Header title={`${label} · Attendance`} subtitle={new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingVertical: 12 }}>
        {[['P', 'Present', C.okSoft, C.ok], ['A', 'Absent', C.badSoft, C.bad], ['L', 'Late', C.warnSoft, C.warn]].map(([k, l, bg, fg]) => (
          <View key={k} style={{ flex: 1, backgroundColor: bg, borderRadius: 10, padding: 10 }}>
            <T size={18} weight="700" style={{ color: fg }}>{counts[k!] ?? 0}</T>
            <T size={13}>{l}</T>
          </View>
        ))}
      </View>
      <T muted size={13} style={{ paddingHorizontal: 20, paddingBottom: 8 }}>Everyone starts Present. Tap a student to mark Absent, tap again for Late.</T>
      {sheet.isLoading ? <Loading /> : (
        <FlatList
          data={sheet.data?.students ?? []}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ paddingHorizontal: 20 }}
          renderItem={({ item: s }) => {
            const st = marks[s.id] ?? 'P';
            const look = LOOK[st]!;
            return (
              <Pressable accessibilityRole="button" accessibilityLabel={`${s.name}, ${look.label}`} onPress={() => setMarks((m) => ({ ...m, [s.id]: NEXT[st] ?? 'P' }))} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderBottomWidth: 1, borderBottomColor: C.lineSoft }}>
                <T muted size={13} style={{ width: 26 }}>{String(s.rollNo ?? '').padStart(2, '0')}</T>
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.line }} />
                <T weight="500" style={{ flex: 1 }}>{s.name}{s.onLeave ? '  (on leave)' : ''}</T>
                <View style={{ width: 76, height: 32, borderRadius: 999, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center' }}>
                  <T size={13} weight="600" style={{ color: look.fg }}>{look.label}</T>
                </View>
              </Pressable>
            );
          }}
        />
      )}
      <View style={{ padding: 20, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.line }}>
        <T muted size={12} style={{ textAlign: 'center' }}>Parents of absent students are notified on submit</T>
        <Button
          title={`${sheet.data?.session ? 'Update' : 'Submit'} · ${(counts.P ?? 0) + (counts.L ?? 0)} of ${total} in class`}
          loading={submit.isPending}
          disabled={!total}
          onPress={() => submit.mutate({ sectionId, date, period: null, records: Object.entries(marks).filter(([, s]) => s !== 'P').map(([studentId, status]) => ({ studentId, status })) })}
        />
      </View>
    </SafeAreaView>
  );
}
