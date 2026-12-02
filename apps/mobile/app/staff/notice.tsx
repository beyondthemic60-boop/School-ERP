import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Switch } from 'react-native';
import { Detail } from '@/components/detail';
import { Button, Card, Input, Row, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction, useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

export default function NoticeCompose() {
  const { can, user } = useAuth();
  const wide = can('communication:approve') || !!user?.roles.includes('office_admin') || !!user?.roles.includes('super_admin');
  const mine = useGet<{ id: string; label: string }[]>(wide ? '/api/r/sections/options' : '/api/attendance/my-sections');
  const [type, setType] = useState<'all' | 'parents' | 'staff' | 'sections'>(wide ? 'all' : 'sections');
  const [ids, setIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sms, setSms] = useState(false);
  const send = useAction<object, { recipients: number }>('POST', '/api/communication/notices', {
    invalidate: ['/api/communication'],
    onSuccess: (r) => {
      Alert.alert('Notice sent', `Delivered to ${r.recipients} people.`);
      router.back();
    },
  });
  return (
    <Detail title="Send notice">
      <Card style={{ gap: 14 }}>
        <T size={14} weight="500">Send to</T>
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {(wide ? (['all', 'parents', 'staff', 'sections'] as const) : (['sections'] as const)).map((t) => (
            <Pressable key={t} onPress={() => setType(t)} style={{ paddingHorizontal: 14, height: 36, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: type === t ? C.accent : C.field, backgroundColor: type === t ? C.accentSoft : C.white }}>
              <T size={14}>{{ all: 'Everyone', parents: 'All parents', staff: 'All staff', sections: 'Selected classes' }[t]}</T>
            </Pressable>
          ))}
        </Row>
        {type === 'sections' && (
          <Row style={{ flexWrap: 'wrap', gap: 8 }}>
            {mine.data?.map((s) => (
              <Pressable key={s.id} onPress={() => setIds(ids.includes(s.id) ? ids.filter((x) => x !== s.id) : [...ids, s.id])} style={{ paddingHorizontal: 12, height: 34, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: ids.includes(s.id) ? C.accent : C.field, backgroundColor: ids.includes(s.id) ? C.accentSoft : C.white }}>
                <T size={13}>{s.label}</T>
              </Pressable>
            ))}
          </Row>
        )}
        <Input label="Title" value={title} onChangeText={setTitle} maxLength={140} />
        <Input label="Message" multiline value={body} onChangeText={setBody} />
        <Row style={{ justifyContent: 'space-between' }}><T size={14} style={{ flex: 1 }}>Also send SMS (for parents without the app)</T><Switch value={sms} onValueChange={setSms} /></Row>
        <Button title="Send" disabled={!title.trim() || !body.trim() || (type === 'sections' && !ids.length)} loading={send.isPending} onPress={() => send.mutate({ title, body, sms, audience: type === 'sections' ? { type, ids } : { type } })} />
      </Card>
    </Detail>
  );
}
