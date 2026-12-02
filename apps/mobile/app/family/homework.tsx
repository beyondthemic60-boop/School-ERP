import { formatDate, todayISO } from '@erp/shared';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Detail } from '@/components/detail';
import { Badge, Button, Card, Empty, Input, Loading, Row, T } from '@/components/ui';
import { API_URL, api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';

interface Hw { id: string; title: string; description: string | null; subject: string; dueDate: string; submission: { status: string; remarks: string | null } | null }

export default function HomeworkScreen() {
  const { child } = useFamily();
  const hw = useGet<Hw[]>(child ? `/api/family/children/${child.student.id}/homework` : null);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (h: Hw, withPhoto: boolean) => {
    if (!child) return;
    setBusy(true);
    try {
      let fileUrl: string | undefined;
      if (withPhoto) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        const pick = perm.granted
          ? await ImagePicker.launchCameraAsync({ quality: 0.6 })
          : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, mediaTypes: ['images'] });
        if (pick.canceled) return;
        const asset = pick.assets[0]!;
        const fd = new FormData();
        fd.append('file', { uri: asset.uri, name: 'homework.jpg', type: asset.mimeType ?? 'image/jpeg' } as unknown as Blob);
        const up = await api<{ url: string }>('/api/uploads', { method: 'POST', body: fd });
        fileUrl = `${API_URL}${up.url}`;
      }
      await api(`/api/academics/homework/${h.id}/submit`, { method: 'POST', json: { studentId: child.student.id, text: text || undefined, fileUrl } });
      setText('');
      setOpen(null);
      hw.refetch();
      Alert.alert('Submitted', 'The teacher will review it.');
    } catch (e) {
      Alert.alert('Could not submit', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Detail title="Homework" subtitle={child?.student.name} onRefresh={hw.refetch} refreshing={hw.isRefetching}>
      {hw.isLoading ? <Loading /> : !hw.data?.length ? <Empty text="No homework yet." /> : hw.data.map((h) => (
        <Card key={h.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T muted size={13}>{h.subject}</T>
            <T size={12} style={{ color: h.dueDate < todayISO() ? '#5B6270' : '#B45309' }}>Due {formatDate(h.dueDate)}</T>
          </Row>
          <T weight="700" style={{ marginTop: 4 }}>{h.title}</T>
          {h.description && <T size={14} muted style={{ marginTop: 2 }}>{h.description}</T>}
          <View style={{ marginTop: 10 }}>
            {h.submission ? (
              <Row><Badge label={h.submission.status === 'checked' ? 'Checked' : h.submission.status === 'redo' ? 'Redo' : 'Submitted'} tone={h.submission.status === 'checked' ? 'ok' : h.submission.status === 'redo' ? 'bad' : 'accent'} />{h.submission.remarks && <T muted size={13}>{h.submission.remarks}</T>}</Row>
            ) : open === h.id ? (
              <View style={{ gap: 10 }}>
                <Input placeholder="Add a note (optional)" value={text} onChangeText={setText} />
                <Row>
                  <Button small variant="secondary" title="Photo and submit" loading={busy} onPress={() => submit(h, true)} style={{ flex: 1 }} />
                  <Button small title="Submit" loading={busy} onPress={() => submit(h, false)} style={{ flex: 1 }} />
                </Row>
              </View>
            ) : h.dueDate >= todayISO() ? (
              <Button small variant="secondary" title="Submit homework" onPress={() => setOpen(h.id)} />
            ) : <Badge label="Not submitted" />}
          </View>
        </Card>
      ))}
    </Detail>
  );
}
