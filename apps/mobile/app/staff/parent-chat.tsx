import { router, useLocalSearchParams } from 'expo-router';
import { ChatThread } from '@/components/chat';

export default function StaffChat() {
  const { studentId, name } = useLocalSearchParams<{ studentId: string; name?: string }>();
  return <ChatThread studentId={studentId} title={`${name?.split(' · ')[0] ?? 'Student'}'s parent`} onBack={() => router.back()} />;
}
