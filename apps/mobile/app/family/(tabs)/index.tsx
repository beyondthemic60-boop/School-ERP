import { formatDate, formatINR, todayISO } from '@erp/shared';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { Card, Divider, Empty, Loading, Row, Screen, T } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

const STATUS = { P: ['Present', C.ok], A: ['Absent', C.bad], L: ['Late', C.warn], H: ['Half day', C.warn] } as const;

export default function ParentHome() {
  const { child, children, setChildId, loading, refetch, refreshing } = useFamily();
  const [picker, setPicker] = useState(false);
  const inbox = useGet<{ unread: number }>('/api/communication/inbox');
  if (loading) return <Loading />;
  if (!child) return <Screen><Empty text="No student is linked to this mobile number yet. Please contact the school office." /></Screen>;
  const st = child.today.status ? STATUS[child.today.status] : null;

  return (
    <Screen refreshing={refreshing} onRefresh={refetch}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Switch child" onPress={() => children.length > 1 && setPicker(true)}>
          <Row>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.line }} />
            <View>
              <T size={17} weight="700">{child.student.name}{children.length > 1 ? ' ▾' : ''}</T>
              <T muted size={13}>{child.student.section} · Roll {child.student.rollNo ?? '—'}</T>
            </View>
          </Row>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Notifications" onPress={() => router.push('/family/messages')} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="notifications-outline" size={20} color={C.ink} />
          {!!inbox.data?.unread && <View style={{ position: 'absolute', top: 6, right: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: C.bad }} />}
        </Pressable>
      </Row>

      {child.feesDue.total > 0 && (
        <Pressable onPress={() => router.push('/family/fees')} style={{ backgroundColor: '#FFF7ED', borderWidth: 1, borderColor: C.warnLine, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <T weight="600">{child.feesDue.nextDueDate && child.feesDue.nextDueDate < todayISO() ? 'Fee overdue' : `Fee due ${formatDate(child.feesDue.nextDueDate)}`}</T>
            <T muted size={13}>{formatINR(child.feesDue.total)} · tap to pay</T>
          </View>
          <View style={{ height: 36, paddingHorizontal: 14, borderRadius: 8, backgroundColor: C.accent, justifyContent: 'center' }}><T weight="600" size={14} style={{ color: C.white }}>Pay</T></View>
        </Pressable>
      )}

      <Row style={{ alignItems: 'stretch' }}>
        <Card style={{ flex: 1 }}>
          <T muted size={13}>Today</T>
          <T size={18} weight="700" style={{ color: st?.[1] ?? C.muted, marginTop: 4 }}>{st?.[0] ?? 'Not marked yet'}</T>
          {child.today.markedAt && <T muted size={12}>Marked {new Date(child.today.markedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</T>}
        </Card>
        <Pressable style={{ flex: 1 }} onPress={() => router.push('/family/attendance')}>
          <Card style={{ flex: 1 }}>
            <T muted size={13}>Attendance</T>
            <T size={18} weight="700" style={{ marginTop: 4 }}>{child.attendancePercent === null ? '—' : `${child.attendancePercent}%`}</T>
            <T muted size={12}>This term</T>
          </Card>
        </Pressable>
      </Row>

      <Row style={{ justifyContent: 'space-between' }}>
        <T size={17} weight="700">Homework</T>
        <Pressable onPress={() => router.push('/family/homework')}><T size={13} style={{ color: C.accentInk }}>See all</T></Pressable>
      </Row>
      <Card style={{ paddingVertical: 4 }}>
        {child.homework.length ? child.homework.slice(0, 3).map((h, i) => (
          <View key={h.id}>
            {i > 0 && <Divider />}
            <Row style={{ justifyContent: 'space-between', paddingVertical: 12 }}>
              <View style={{ flex: 1 }}>
                <T weight="600">{h.subject} · {h.title}</T>
                {h.submitted && <T size={12} style={{ color: C.ok }}>Submitted</T>}
              </View>
              <T size={12} style={{ color: h.dueDate <= addDay(todayISO()) ? C.warn : C.muted }}>Due {h.dueDate === addDay(todayISO()) ? 'tomorrow' : formatDate(h.dueDate)}</T>
            </Row>
          </View>
        )) : <Empty text="No homework due." />}
      </Card>

      <T size={17} weight="700">Explore</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {([
          ['Results', 'ribbon-outline', '/family/results'],
          ['Timetable', 'calendar-outline', '/family/timetable'],
          ['Bus tracking', 'bus-outline', '/family/bus'],
          ['Apply leave', 'document-text-outline', '/family/leave'],
          ['Online tests', 'create-outline', '/family/tests'],
          ['Notices', 'megaphone-outline', '/family/messages'],
        ] as const).map(([label, ic, href]) => (
          <Pressable key={label} accessibilityRole="button" onPress={() => router.push(href)} style={{ width: '31%', flexGrow: 1, height: 76, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Ionicons name={ic} size={22} color={C.muted} />
            <T size={13}>{label}</T>
          </Pressable>
        ))}
      </View>

      <Modal visible={picker} transparent animationType="fade" onRequestClose={() => setPicker(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'flex-end' }} onPress={() => setPicker(false)}>
          <View style={{ backgroundColor: C.white, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, gap: 8 }}>
            <T size={17} weight="700">Choose child</T>
            {children.map((c) => (
              <Pressable key={c.student.id} onPress={() => { setChildId(c.student.id); setPicker(false); }} style={{ paddingVertical: 12 }}>
                <T weight={c.student.id === child.student.id ? '700' : '400'}>{c.student.name} · {c.student.section}</T>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const addDay = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  x.setDate(x.getDate() + 1);
  return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
