import { ScrollView, StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '@/theme';
import { Text } from '../Text';
import { inlineText, type Align, type Inline } from './parse';
import { Spans } from './Spans';

type Props = { align: Align[]; head: Inline[][]; rows: Inline[][][] };

const CHAR = 8.5;
const MIN = 72;
const MAX = 240;

/** A table: columns sized by their widest cell (no auto layout in React Native), scrolling sideways when wider than the screen. */
export function Table({ align, head, rows }: Props) {
  const t = useTheme();
  const widths = head.map((h, c) => {
    const longest = Math.max(...[h, ...rows.map((r) => r[c] ?? [])].map((cell) => inlineText(cell).length));
    return Math.min(MAX, Math.max(MIN, longest * CHAR + space.md * 2));
  });
  const line = (cellsOf: Inline[][], head: boolean, last: boolean) => (
    <View style={[styles.row, head ? { backgroundColor: t.surface } : !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.surface }]}>
      {cellsOf.map((cell, c) => (
        <View key={c} style={[styles.cell, { width: widths[c] }]}>
          <Text selectable variant={head ? 'label' : 'body'} align={align[c]}>
            <Spans nodes={cell} bold={head} />
          </Text>
        </View>
      ))}
    </View>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.table, { borderColor: t.surface }]}>
      <View>
        {line(head, true, false)}
        {rows.map((r, i) => (
          <View key={i}>{line(r, false, i === rows.length - 1)}</View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  table: { borderWidth: 2, borderRadius: radius.control, flexGrow: 0 },
  row: { flexDirection: 'row' },
  cell: { paddingHorizontal: space.md, paddingVertical: space.sm },
});
