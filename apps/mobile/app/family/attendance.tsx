import { todayISO } from '@erp/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Card, Header, Loading, Row, T } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native';

const COLORS: Record<string, string> = { P: C.ok, A: C.bad, L: C.warn, H: C.warn };

export default function AttendanceScreen() {
  const { child } = useFamily();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const a = useGet<{ percent: number | null; days: { date: string; status: string }[] }>(child ? `/api/family/children/${child.student.id}/attendance?month=${month}` : null);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(y, m - 1, 1);
  const daysIn = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday first
  const byDate = new Map(a.data?.days.map((d) => [d.date, d.status]));
  const shift = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const absent = a.data?.days.filter((d) => d.status === 'A').length ?? 0;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.canvas }}>
      <Header title="Attendance" subtitle={child?.student.name} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Pressable accessibilityLabel="Previous month" onPress={() => shift(-1)} style={{ padding: 8 }}><T size={20}>‹</T></Pressable>
          <T weight="700" size={17}>{first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</T>
          <Pressable accessibilityLabel="Next month" disabled={month >= todayISO().slice(0, 7)} onPress={() => shift(1)} style={{ padding: 8, opacity: month >= todayISO().slice(0, 7) ? 0.3 : 1 }}><T size={20}>›</T></Pressable>
        </Row>
        {a.isLoading ? <Loading /> : (
          <>
            <Row>
              <Card style={{ flex: 1 }}><T muted size={13}>This month</T><T size={22} weight="700">{a.data?.percent === null ? '—' : `${a.data?.percent}%`}</T></Card>
              <Card style={{ flex: 1 }}><T muted size={13}>Days absent</T><T size={22} weight="700" style={{ color: absent ? C.bad : C.ink }}>{absent}</T></Card>
            </Row>
            <Card>
              <View style={{ flexDirection: 'row' }}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <T key={i} muted size={12} style={{ width: '14.28%', textAlign: 'center' }}>{d}</T>)}</View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                {Array.from({ length: lead }).map((_, i) => <View key={`l${i}`} style={{ width: '14.28%', height: 40 }} />)}
                {Array.from({ length: daysIn }).map((_, i) => {
                  const date = `${month}-${String(i + 1).padStart(2, '0')}`;
                  const st = byDate.get(date);
                  return (
                    <View key={date} accessibilityLabel={`${i + 1}: ${st ?? 'no record'}`} style={{ width: '14.28%', height: 40, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: st ? (st === 'P' ? C.okSoft : st === 'A' ? C.bad : C.warnSoft) : 'transparent' }}>
                        <T size={13} style={{ color: st === 'A' ? C.white : st ? COLORS[st] : C.muted }}>{i + 1}</T>
                      </View>
                    </View>
                  );
                })}
              </View>
            </Card>
            <Row style={{ justifyContent: 'center' }}>
              {[['Present', C.okSoft], ['Absent', C.bad], ['Late', C.warnSoft]].map(([l, c]) => <Row key={l} style={{ gap: 6 }}><View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c }} /><T muted size={12}>{l}</T></Row>)}
            </Row>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
