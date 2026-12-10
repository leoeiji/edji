import { StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '@/theme';
import { Icon, IconTile, Row, Stack, Text, Touchable, type IconName } from '@/ui';
import { describeNode, describeTrigger, type DescribeContext } from '../describe';
import { flowOf, type FlowItem } from '../graph/flow';
import type { Graph, GraphNode, Trigger } from '../types';
import { routineIcon } from '../panel';

const ICONS: Partial<Record<GraphNode['kind'], IconName>> = {
  notify: 'bell',
  speak: 'mic',
  open_app: 'grid',
  open_url: 'file',
  sound_mode: 'bell',
  ask_agent: 'chat',
  run_tool: 'plug',
  condition: 'drag',
  switch: 'drag',
  classify: 'drag',
  foreach: 'right',
  wait: 'clock',
  ask_user: 'chat',
  http: 'plug',
  set_var: 'note',
  get_var: 'note',
};

/**
 * The routine as a graph (ADR 0044, Figma 5m.3): the trigger, then the nodes in order, with the paths of a choice
 * nested under it ("Verdadeiro", "Falso", "Para cada"). A tap opens the node's settings.
 */
export function GraphView({ graph, trigger, ctx, onOpen }: { graph: Graph; trigger: Trigger; ctx: DescribeContext; onOpen(node: GraphNode): void }) {
  const t = useTheme();
  return (
    <Stack gap="sm">
      <Row gap="md" style={[styles.tile, { backgroundColor: t.surface }]}>
        <IconTile name={routineIcon({ trigger, actions: [], createdBy: 'agent' })} size={36} />
        <Text variant="label" grow>
          {describeTrigger(trigger, ctx)}
        </Text>
      </Row>
      <Items items={flowOf(graph)} ctx={ctx} onOpen={onOpen} />
    </Stack>
  );
}

function Items({ items, ctx, onOpen }: { items: FlowItem[]; ctx: DescribeContext; onOpen(node: GraphNode): void }) {
  const t = useTheme();
  return (
    <Stack gap="sm">
      {items.map((item) => (
        <Stack key={`${item.node.id}${item.again ? '-again' : ''}`} gap="sm">
          <View style={[styles.link, { backgroundColor: t.muted }]} />
          {item.again ? (
            <Text variant="caption" color="muted" style={styles.again}>
              segue em “{describeNode(item.node, ctx)}”
            </Text>
          ) : (
            <Touchable
              onPress={() => onOpen(item.node)}
              accessibilityLabel={describeNode(item.node, ctx)}
              accessibilityHint="Abre os ajustes do passo"
              style={[styles.tile, { backgroundColor: t.surface }]}
            >
              <Row gap="md">
                <Icon name={ICONS[item.node.kind] ?? 'drag'} size={20} color="muted" />
                <Text grow>{capitalize(describeNode(item.node, ctx))}</Text>
                <Icon name="right" size={16} color="muted" />
              </Row>
            </Touchable>
          )}
          {item.paths.map((path) => (
            <View key={path.key} style={[styles.path, { borderLeftColor: t.muted }]}>
              <Text variant="caption" color="muted">
                {path.label}
              </Text>
              <Items items={path.items} ctx={ctx} onOpen={onOpen} />
            </View>
          ))}
          {item.onError && (
            <Text variant="caption" color="muted" style={styles.again}>
              Se falhar: {describeNode(item.onError, ctx)}
            </Text>
          )}
        </Stack>
      ))}
    </Stack>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const styles = StyleSheet.create({
  tile: { padding: space.md, borderRadius: radius.corner },
  link: { width: 2, height: 10, marginLeft: space.lg, opacity: 0.4 },
  path: { marginLeft: space.lg, paddingLeft: space.md, borderLeftWidth: 2, gap: space.sm },
  again: { marginLeft: space.sm },
});
