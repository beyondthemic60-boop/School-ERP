import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/lib/theme';

export function Screen({ children, refreshing, onRefresh, bg = C.canvas, scroll = true, footer }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void; bg?: string; scroll?: boolean; footer?: ReactNode }) {
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: bg }}>
      {scroll ? (
        <ScrollView contentContainerStyle={s.screen} refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
      {footer}
    </SafeAreaView>
  );
}

export const T = ({ children, style, muted, size = 15, weight, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean; size?: number; weight?: '400' | '500' | '600' | '700'; numberOfLines?: number }) => (
  <Text numberOfLines={numberOfLines} style={[{ color: muted ? C.muted : C.ink, fontSize: size, fontWeight: weight }, style]}>
    {children}
  </Text>
);

export function Card({ children, style, accent }: { children: ReactNode; style?: StyleProp<ViewStyle>; accent?: boolean }) {
  return <View style={[s.card, accent && { borderColor: C.accent, borderWidth: 2 }, style]}>{children}</View>;
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, style, small }: { title: string; onPress?: PressableProps['onPress']; variant?: 'primary' | 'secondary' | 'danger'; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        small && { height: 36, paddingHorizontal: 14, borderRadius: 8 },
        primary ? { backgroundColor: C.accent } : { backgroundColor: C.white, borderWidth: 1, borderColor: variant === 'danger' ? C.bad : C.field },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={primary ? C.white : C.accent} /> : <Text style={{ color: primary ? C.white : variant === 'danger' ? C.bad : C.ink, fontWeight: '600', fontSize: small ? 14 : 16 }}>{title}</Text>}
    </Pressable>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'ok' | 'warn' | 'bad' | 'neutral' | 'accent' }) {
  const t = { ok: [C.okSoft, C.ok], warn: [C.warnSoft, C.warn], bad: [C.badSoft, C.bad], neutral: [C.lineSoft, C.muted], accent: [C.accentSoft, C.accentInk] }[tone];
  return (
    <View style={{ backgroundColor: t[0], borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text style={{ color: t[1], fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export const Input = ({ containerStyle, ...p }: TextInputProps & { label?: string; containerStyle?: StyleProp<ViewStyle> }) => (
  <View style={[{ gap: 6 }, containerStyle]}>
    {p.label && <T size={14} weight="500">{p.label}</T>}
    <TextInput placeholderTextColor="#8A909C" {...p} style={[s.input, p.multiline && { height: 96, paddingTop: 12, textAlignVertical: 'top' }, p.style]} />
  </View>
);

export const Loading = () => (
  <View style={{ padding: 40 }}>
    <ActivityIndicator color={C.accent} />
  </View>
);
export const Empty = ({ text }: { text: string }) => (
  <T muted size={14} style={{ textAlign: 'center', paddingVertical: 24 }}>
    {text}
  </T>
);

export function Header({ title, subtitle, onBack, right }: { title: string; subtitle?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <View style={s.header}>
      {onBack && (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.round}>
          <Text style={{ fontSize: 20, color: C.ink }}>‹</Text>
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <T size={18} weight="700">{title}</T>
        {subtitle && <T muted size={13}>{subtitle}</T>}
      </View>
      {right}
    </View>
  );
}

export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}>{children}</View>;
export const Divider = () => <View style={{ height: 1, backgroundColor: C.lineSoft }} />;

export const s = StyleSheet.create({
  screen: { padding: 20, gap: 16, paddingBottom: 32 },
  card: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 16 },
  btn: { height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  input: { height: 52, borderWidth: 1, borderColor: C.field, borderRadius: 10, paddingHorizontal: 14, fontSize: 16, color: C.ink, backgroundColor: C.white },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', backgroundColor: C.white },
});
