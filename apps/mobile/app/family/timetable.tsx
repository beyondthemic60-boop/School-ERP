import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Detail } from '@/components/detail';
import { Card, Divider, Empty, Loading, Row, T } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

export default function Timetable() {
  const { child } = useFamily();
  const today = new Date().getDay();
  const [day, setDay] = useState(today >= 1 && today <= 6 ? today : 1);
  const t = useGet<{ days: string[]; slots: { day: number; period: number; startTime: string; endTime: string; subject: string; teacher: string }[] }>(child ? `/api/family/children/${child.student.id}/timetable` : null);
  const slots = t.data?.slots.filter((s) => s.day === day) ?? [];
  return (
    <Detail title="Timetable" subtitle={child?.student.section}>
      <Row style={{ gap: 6 }}>
        {(t.data?.days ?? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map((d, i) => (
          <Pressable key={d} accessibilityRole="tab" accessibilityState={{ selected: day === i + 1 }} onPress={() => setDay(i + 1)} style={{ flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: day === i + 1 ? C.accent : C.white, borderWidth: 1, borderColor: day === i + 1 ? C.accent : C.line }}>
            <T size={13} weight="600" style={{ color: day === i + 1 ? C.white : C.ink }}>{d}</T>
          </Pressable>
        ))}
      </Row>
      {t.isLoading ? <Loading /> : (
        <Card style={{ paddingVertical: 4 }}>
          {slots.length ? slots.map((s, i) => (
            <View key={s.period}>
              {i > 0 && <Divider />}
              <Row style={{ paddingVertical: 12 }}>
                <View style={{ width: 56 }}><T weight="700">P{s.period}</T><T muted size={12}>{s.startTime.slice(0, 5)}</T></View>
                <View style={{ flex: 1 }}><T weight="600">{s.subject}</T><T muted size={13}>{s.teacher}</T></View>
              </Row>
            </View>
          )) : <Empty text="No classes on this day." />}
        </Card>
      )}
    </Detail>
  );
}
