import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme';
import { memoryDay, sourceLabel } from '../format';
import type { Memory } from '../types';

type Props = { memory: Memory; first: boolean; onPress(): void };

/** One memory in the list: the text, its day, and whether the person asked for it. */
export function MemoryRow({ memory, first, onPress }: Props) {
  const t = useTheme();
  const extra = [memory.people.join(', '), memory.place ?? ''].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.row, !first && { borderTopColor: t.line, borderTopWidth: StyleSheet.hairlineWidth }]}
    >
      <Text style={[styles.text, { color: t.text }]}>{memory.text}</Text>
      {extra ? <Text style={[styles.meta, { color: t.muted }]}>{extra}</Text> : null}
      <View style={styles.metaRow}>
        <Text style={[styles.meta, { color: t.muted }]}>{memoryDay(memory)} · </Text>
        <Text style={[styles.meta, memory.source === 'user' ? { color: t.skillUser, fontWeight: '700' } : { color: t.muted }]}>
          {sourceLabel(memory)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 14, paddingVertical: 12, gap: 4, minHeight: 44 },
  text: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap' },
  meta: { fontSize: 12 },
});
