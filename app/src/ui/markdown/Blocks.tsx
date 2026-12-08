import { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '@/theme';
import { Text } from '../Text';
import type { Block, Chunk } from './parse';
import { Spans } from './Spans';
import { Table } from './Table';

/** One block of a reply. */
export function BlockView({ block }: { block: Block }) {
  const t = useTheme();
  switch (block.t) {
    case 'paragraph':
      return (
        <Text selectable>
          <Spans nodes={block.inline} />
        </Text>
      );
    case 'heading':
      return (
        <Text selectable accessibilityRole="header" variant={block.level === 1 ? 'title' : 'label'}>
          <Spans nodes={block.inline} bold />
        </Text>
      );
    case 'list':
      return (
        <View style={styles.list}>
          {block.items.map((item, i) => (
            <View key={i} style={[styles.item, { paddingLeft: item.depth * space.xl }]}>
              <Text color="muted" style={styles.marker}>
                {item.marker}
              </Text>
              <Text selectable grow>
                <Spans nodes={item.inline} />
              </Text>
            </View>
          ))}
        </View>
      );
    case 'code':
      return (
        <View style={[styles.code, { backgroundColor: t.surface }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Text selectable variant="mono">
              {block.text}
            </Text>
          </ScrollView>
        </View>
      );
    case 'quote':
      return (
        <View style={[styles.quote, { borderLeftColor: t.muted }]}>
          {block.blocks.map((b, i) => (
            <BlockView key={i} block={b} />
          ))}
        </View>
      );
    case 'table':
      return <Table align={block.align} head={block.head} rows={block.rows} />;
    case 'rule':
      return <View style={[styles.rule, { backgroundColor: t.surface }]} />;
  }
}

/** A top-level block redraws only when its source changes: while a reply streams, the finished ones stay as they are. */
export const ChunkView = memo(
  ({ chunk }: { chunk: Chunk }) => <BlockView block={chunk.block} />,
  (a, b) => a.chunk.raw === b.chunk.raw,
);

const styles = StyleSheet.create({
  list: { gap: space.xs },
  item: { flexDirection: 'row', gap: space.sm },
  marker: { minWidth: space.xl, textAlign: 'right' },
  code: { borderRadius: radius.control, paddingHorizontal: space.lg, paddingVertical: space.md },
  quote: { borderLeftWidth: 3, paddingLeft: space.md, gap: space.sm },
  rule: { height: 2 },
});
