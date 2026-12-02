import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAction, useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';
import { Button, Empty, Header, T } from './ui';

interface Msg { id: string; body: string; sentAt: string; fromName: string; mine: boolean }

/** One conversation about a student between parent and teacher. Phone numbers are never shown. */
export function ChatThread({ studentId, title, subtitle, onBack }: { studentId: string; title: string; subtitle?: string; onBack: () => void }) {
  const t = useGet<{ with: string | null; messages: Msg[] }>(`/api/communication/threads/${studentId}`, { refetchInterval: 10_000 });
  const [text, setText] = useState('');
  const list = useRef<FlatList<Msg>>(null);
  const send = useAction<{ studentId: string; body: string }>('POST', '/api/communication/messages', {
    invalidate: [`/api/communication/threads`],
    onSuccess: () => setText(''),
  });
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.canvas }}>
      <Header title={t.data?.with ?? title} subtitle={subtitle} onBack={onBack} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={list}
          data={t.data?.messages ?? []}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 8 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={<Empty text="Start the conversation." />}
          renderItem={({ item: m }) => (
            <View style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '80%', backgroundColor: m.mine ? C.accent : C.white, borderWidth: m.mine ? 0 : 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
              {!m.mine && <T size={12} weight="600">{m.fromName}</T>}
              <T size={15} style={{ color: m.mine ? C.white : C.ink }}>{m.body}</T>
              <T size={11} style={{ color: m.mine ? 'rgba(255,255,255,0.8)' : C.muted, textAlign: 'right' }}>{new Date(m.sentAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</T>
            </View>
          )}
        />
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line }}>
          <TextInput accessibilityLabel="Message" placeholder="Write a message…" placeholderTextColor="#8A909C" value={text} onChangeText={setText} style={{ flex: 1, height: 44, borderWidth: 1, borderColor: C.field, borderRadius: 10, paddingHorizontal: 12, fontSize: 15, color: C.ink }} />
          <Button small title="Send" loading={send.isPending} disabled={!text.trim()} onPress={() => send.mutate({ studentId, body: text.trim() })} style={{ height: 44 }} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
