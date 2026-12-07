import { View } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Row, Stack, Text } from '@/ui';
import { layoutDiagram, type Diagram } from '../diagram';
import { toneColor } from '../format';
import type { DiagramNode } from '../types';

/** One box: the Edji's corner, the tone on the left edge. */
function Box({ node }: { node: DiagramNode }) {
  const t = useTheme();
  return (
    <View
      style={[
        { flex: 1, backgroundColor: t.surface, paddingVertical: space.sm, paddingHorizontal: space.md, gap: space.xs, borderLeftWidth: 3, borderLeftColor: t[node.tone ? toneColor(node.tone) : 'muted'] },
        speakerCorners('edji', radius.corner * 2),
      ]}
    >
      <Text variant="label" color={node.tone === 'bad' ? 'danger' : 'text'}>
        {node.label}
      </Text>
      {node.detail && (
        <Text variant="caption" color="muted">
          {node.detail}
        </Text>
      )}
    </View>
  );
}

/** The arrow between two rows, with what the arrows into the row below say. */
function Arrow({ labels }: { labels: string[] }) {
  return (
    <Row gap="sm" justify="center" accessible={false}>
      <Text variant="label" color="muted">
        ↓
      </Text>
      {labels.length > 0 && (
        <Text variant="caption" color="muted">
          {labels.join(' · ')}
        </Text>
      )}
    </Row>
  );
}

/**
 * The `diagram` block (ADR 0031), drawn with Views from the rows of
 * `layoutDiagram`: boxes side by side in a row, arrows between rows, a line
 * back to the start in a cycle, and columns in a comparison.
 */
export function DiagramBlock({ block }: { block: Diagram }) {
  const layout = layoutDiagram(block);
  return (
    <Stack gap="sm">
      {block.title && <Text variant="label">{block.title}</Text>}
      {layout.kind === 'columns' ? (
        <Row gap="sm" align="stretch">
          {layout.columns.map((col, i) => (
            <Stack key={i} gap="sm" grow>
              {col.map((n) => (
                <Box key={n.id} node={n} />
              ))}
            </Stack>
          ))}
        </Row>
      ) : (
        <Stack gap="xs">
          {layout.rows.map((row, i) => (
            <Stack key={i} gap="xs">
              {i > 0 && <Arrow labels={row.arrowLabels} />}
              <Row gap="sm" align="stretch">
                {row.nodes.map((n) => (
                  <Box key={n.id} node={n} />
                ))}
              </Row>
            </Stack>
          ))}
          {layout.loopsTo && (
            <Text variant="caption" color="muted" align="center">
              {`↺ volta para ${layout.loopsTo}`}
            </Text>
          )}
        </Stack>
      )}
      {block.caption && (
        <Text variant="caption" color="muted">
          {block.caption}
        </Text>
      )}
    </Stack>
  );
}
