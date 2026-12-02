import { formatINRShort, type DashboardSummary } from '@erp/shared';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Badge, Button, Card, Empty, Loading, Row, Screen, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Slot { id: string; sectionId: string; section: string; subject: string; periodNo: number; startTime: string; endTime: string; substitution?: boolean }
interface MySection { id: string; label: string; markedAt: string | null; isClassTeacher: boolean }

export default function StaffHome() {
  const { user, can } = useAuth();
  const today = useGet<{ classes: Slot[] }>('/api/timetable/today');
  const mine = useGet<MySection[]>(can('attendance:view') ? '/api/attendance/my-sections' : null);
  const hw = useGet<{ toReview: number }[]>(can('academics:view') ? '/api/academics/homework' : null);
  const dash = useGet<DashboardSummary>(can('fees:view') || user?.roles.includes('principal') ? '/api/dashboard' : null);
  const leave = useGet<unknown[]>('/api/attendance/leave/pending');
  const inbox = useGet<{ unread: number }>('/api/communication/inbox');
  const refresh = () => [today, mine, hw, dash, leave, inbox].forEach((q) => q.refetch());

  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const classes = today.data?.classes ?? [];
  const current = classes.find((c) => c.startTime.slice(0, 5) <= hhmm && c.endTime.slice(0, 5) > hhmm) ?? classes.find((c) => c.startTime.slice(0, 5) > hhmm);
  const pendingAttendance = mine.data?.filter((s) => s.isClassTeacher && !s.markedAt) ?? [];
  const toCheck = hw.data?.reduce((a, h) => a + h.toReview, 0) ?? 0;

  return (
    <Screen refreshing={today.isRefetching} onRefresh={refresh}>
      <Row style={{ justifyContent: 'space-between' }}>
        <View>
          <T muted size={13}>{now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</T>
          <T size={22} weight="700">Hello, {user?.name.split(' ')[0]}</T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Notifications" onPress={() => router.push('/staff/messages')} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="notifications-outline" size={20} color={C.ink} />
          {!!inbox.data?.unread && <View style={{ position: 'absolute', top: 6, right: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: C.bad }} />}
        </Pressable>
      </Row>

      <Card style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <View><T size={20} weight="700">{classes.length}</T><T muted size={13}>classes today</T></View>
        <View><T size={20} weight="700" style={{ color: pendingAttendance.length ? C.warn : C.ink }}>{pendingAttendance.length}</T><T muted size={13}>attendance due</T></View>
        <View><T size={20} weight="700">{toCheck}</T><T muted size={13}>homework to check</T></View>
      </Card>

      {dash.data && (
        <Card style={{ gap: 6 }}>
          <T weight="700">School today</T>
          <Row style={{ justifyContent: 'space-between' }}><T muted size={14}>Students present</T><T weight="600">{dash.data.students.marked ? Math.round((dash.data.students.present / dash.data.students.marked) * 100) : '—'}%</T></Row>
          <Row style={{ justifyContent: 'space-between' }}><T muted size={14}>Staff present</T><T weight="600">{dash.data.staff.present} / {dash.data.staff.total}</T></Row>
          <Row style={{ justifyContent: 'space-between' }}><T muted size={14}>Fees this month</T><T weight="600">{formatINRShort(dash.data.fees.collectedThisMonth)}</T></Row>
        </Card>
      )}

      {!!leave.data?.length && (
        <Pressable onPress={() => router.push('/staff/approvals')}>
          <Card style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderColor: C.warnLine, backgroundColor: '#FFF7ED' }}>
            <T weight="600">{leave.data.length} leave request{leave.data.length > 1 ? 's' : ''} to approve</T>
            <T style={{ color: C.accentInk }}>Review ›</T>
          </Card>
        </Pressable>
      )}

      <Row style={{ justifyContent: 'space-between' }}><T size={17} weight="700">Today&apos;s classes</T></Row>
      {today.isLoading ? <Loading /> : !classes.length ? <Card><Empty text="No classes today." /></Card> : classes.map((c) => {
        const now = c === current;
        const sec = mine.data?.find((s) => s.id === c.sectionId);
        return (
          <Card key={c.id} accent={now} style={{ gap: 10 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T weight="600">{c.section} · {c.subject}</T>
                <T muted size={13}>Period {c.periodNo} · {c.startTime.slice(0, 5)}–{c.endTime.slice(0, 5)}{sec?.isClassTeacher ? ' · Class teacher' : ''}</T>
              </View>
              {c.substitution ? <Badge label="Substitution" tone="warn" /> : now ? <T size={12} weight="600" style={{ color: C.accentInk }}>Now</T> : null}
            </Row>
            {now && sec && !sec.markedAt && <Button title="Mark attendance" onPress={() => router.push({ pathname: '/staff/mark-attendance', params: { sectionId: c.sectionId } })} />}
          </Card>
        );
      })}

      <T size={17} weight="700">Quick actions</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {([
          ['Post homework', '/staff/post-homework', can('academics:create')],
          ['Enter marks', '/staff/marks', can('exams:create')],
          ['Apply leave', '/staff/my-leave', true],
          ['Message parents', '/staff/messages', true],
          ['Send notice', '/staff/notice', can('communication:create')],
          ['Approvals', '/staff/approvals', can('hr:approve') || can('attendance:view')],
        ] as const).filter(([, , ok]) => ok).map(([label, href]) => (
          <Pressable key={label} accessibilityRole="button" onPress={() => router.push(href)} style={{ width: '48.5%', height: 64, borderWidth: 1, borderColor: C.line, borderRadius: 14, backgroundColor: C.white, justifyContent: 'center', paddingHorizontal: 16 }}>
            <T weight="500">{label}</T>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
