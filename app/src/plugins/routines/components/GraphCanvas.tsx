import { ScrollView, View, useWindowDimensions } from 'react-native';
import Svg, { Path, Polygon } from 'react-native-svg';
import { useTheme, wireColors } from '@/theme';
import { Text } from '@/ui';
import { type DescribeContext } from '../describe';
import { familyOf, nodeDetail, nodeTitle, triggerLine } from '../graph/family';
import { layoutGraph, TRIGGER_ID } from '../graph/layout';
import { nodeIcon } from '../graph/look';
import type { Graph, GraphNode, Trigger } from '../types';
import { NodeCard, type NodeState } from './NodeCard';

type Props = {
  graph: Graph;
  trigger: Trigger;
  ctx: DescribeContext;
  /** What a run did, by node id; missing is `normal`. */
  states?: Record<string, NodeState>;
  selectedId?: string | null;
  onOpen(node: GraphNode): void;
};

/**
 * The routine's graph drawn like Figma 5m.3: the trigger on top and the nodes below it, wires with arrows, the exits
 * of a condition side by side. A wide graph scrolls sideways. Tapping a node opens its settings.
 */
export function GraphCanvas({ graph, trigger, ctx, states = {}, selectedId, onOpen }: Props) {
  const t = useTheme();
  const { width: screen } = useWindowDimensions();
  const layout = layoutGraph(graph, screen);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const line = triggerLine(trigger, ctx);
  const wires = wireColors(t);
  const canvas = wires.canvas;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: screen }} nestedScrollEnabled style={{ backgroundColor: canvas }}>
      <View style={{ width: layout.width, height: layout.height, backgroundColor: canvas }}>
        <Svg width={layout.width} height={layout.height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
          {layout.wires.map((w, i) => {
            const lit = states[w.from] === 'aceso' && states[w.to] === 'aceso';
            const color = w.error ? wires.error : w.list ? wires.list : lit ? wires.lit : wires.plain;
            const d = w.points.map(([x, y], j) => `${j === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
            const [ex, ey] = w.points[w.points.length - 1];
            return (
              <View key={i}>
                <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeDasharray={w.error ? '5 4' : undefined} />
                <Polygon points={`${ex - 5},${ey - 7} ${ex + 5},${ey - 7} ${ex},${ey}`} fill={color} />
              </View>
            );
          })}
        </Svg>
        {layout.wires.map((w, i) =>
          w.label && w.labelAt ? (
            <Text key={`l${i}`} variant="graphEdge" color="muted" style={{ position: 'absolute', left: w.labelAt[0], top: w.labelAt[1] }}>
              {w.label}
            </Text>
          ) : null,
        )}
        {layout.nodes.map((p) => {
          const left = { position: 'absolute' as const, left: p.x, top: p.y };
          if (p.id === TRIGGER_ID) {
            return (
              <View key={p.id} style={left}>
                <NodeCard family="gatilho" icon="zap" title={line.title} detail={line.detail} width={p.w} state={states[p.id]} />
              </View>
            );
          }
          const node = byId.get(p.id);
          if (!node) return null;
          const family = familyOf(node);
          return (
            <View key={p.id} style={left}>
              <NodeCard
                family={family}
                icon={nodeIcon(node, family)}
                title={nodeTitle(node)}
                detail={nodeDetail(node, ctx)}
                width={p.w}
                state={states[p.id]}
                selected={selectedId === p.id}
                onPress={() => onOpen(node)}
              />
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
