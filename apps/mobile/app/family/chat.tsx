import { router } from 'expo-router';
import { ChatThread } from '@/components/chat';
import { Loading } from '@/components/ui';
import { useFamily } from '@/lib/family';

export default function FamilyChat() {
  const { child } = useFamily();
  if (!child) return <Loading />;
  return <ChatThread studentId={child.student.id} title="Class teacher" subtitle={`About ${child.student.name}`} onBack={() => router.back()} />;
}
