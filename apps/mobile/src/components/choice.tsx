import { Pressable, ScrollView, View } from 'react-native';
import { C } from '@/lib/theme';
import { T } from './ui';

/** Horizontal chip picker — the mobile replacement for a dropdown */
export function Choice<V extends string>({ label, options, value, onChange }: { label?: string; options: { id: V; label: string }[]; value: V | '' | null; onChange: (v: V) => void }) {
  return (
    <View style={{ gap: 6 }}>
      {label && <T size={14} weight="500">{label}</T>}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable key={o.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.id)} style={{ paddingHorizontal: 14, height: 38, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: on ? C.accent : C.field, backgroundColor: on ? C.accentSoft : C.white }}>
              <T size={14} weight={on ? '600' : '400'} style={{ color: on ? C.accentInk : C.ink }}>{o.label}</T>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
