import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Button, Card, Divider, Row, Screen, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useFamily } from '@/lib/family';
import { C } from '@/lib/theme';

const ITEMS = [
  ['Attendance', 'calendar-number-outline', '/family/attendance'],
  ['Homework', 'book-outline', '/family/homework'],
  ['Results and report cards', 'ribbon-outline', '/family/results'],
  ['Timetable', 'calendar-outline', '/family/timetable'],
  ['Online tests', 'create-outline', '/family/tests'],
  ['School bus', 'bus-outline', '/family/bus'],
  ['Leave requests', 'document-text-outline', '/family/leave'],
] as const;

export default function More() {
  const { user, signOut } = useAuth();
  const { children, child, setChildId } = useFamily();
  return (
    <Screen>
      <T size={22} weight="700">Profile</T>
      <Card>
        <T weight="700">{user?.name}</T>
        <T muted size={13}>{user?.phone}</T>
        {children.length > 1 && (
          <View style={{ marginTop: 12, gap: 8 }}>
            <T muted size={13}>Children</T>
            <Row style={{ flexWrap: 'wrap' }}>
              {children.map((c) => (
                <Pressable key={c.student.id} onPress={() => setChildId(c.student.id)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: c.student.id === child?.student.id ? C.accent : C.field, backgroundColor: c.student.id === child?.student.id ? C.accentSoft : C.white }}>
                  <T size={13}>{c.student.name}</T>
                </Pressable>
              ))}
            </Row>
          </View>
        )}
      </Card>
      <Card style={{ paddingVertical: 4 }}>
        {ITEMS.map(([label, icon, href], i) => (
          <View key={label}>
            {i > 0 && <Divider />}
            <Pressable accessibilityRole="button" onPress={() => router.push(href)}>
              <Row style={{ paddingVertical: 14 }}>
                <Ionicons name={icon} size={20} color={C.muted} />
                <T style={{ flex: 1 }}>{label}</T>
                <T muted>›</T>
              </Row>
            </Pressable>
          </View>
        ))}
      </Card>
      <Button variant="danger" title="Sign out" onPress={async () => { await signOut(); router.replace('/login'); }} />
    </Screen>
  );
}
