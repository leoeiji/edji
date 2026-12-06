import { useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, View } from 'react-native';
import { space } from '@/theme';
import { Icon } from './Icon';
import { Row } from './layout';

type Props<T> = {
  items: T[];
  keyOf(item: T): string;
  /** Every row has this height, so a drag knows where it is. */
  rowHeight: number;
  renderRow(item: T): ReactNode;
  /** Called once, when a drag ends, with the item's old and new place. */
  onMove(from: number, to: number): void;
  /** What a row is called for TalkBack's "Subir" and "Descer". */
  labelOf(item: T): string;
};

/** Where a row dragged [dy] from [from] lands, in a list of [count] rows of [rowHeight]. */
export function dropIndex(from: number, dy: number, rowHeight: number, count: number): number {
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowHeight)));
}

/**
 * Rows reordered by dragging the handle on their right; the others make room
 * while it moves. TalkBack moves a row with the handle's "Subir" and "Descer" (adjustable).
 */
export function DragList<T>({ items, keyOf, rowHeight, renderRow, onMove, labelOf }: Props<T>) {
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const latest = useRef({ count: items.length, onMove });
  latest.current = { count: items.length, onMove };

  const responders = useMemo(
    () =>
      items.map((_, from) =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderTerminationRequest: () => false,
          onPanResponderGrant: () => setDrag({ from, dy: 0 }),
          onPanResponderMove: (_e, g) => setDrag({ from, dy: g.dy }),
          onPanResponderRelease: (_e, g) => {
            setDrag(null);
            const to = dropIndex(from, g.dy, rowHeight, latest.current.count);
            if (to !== from) latest.current.onMove(from, to);
          },
          onPanResponderTerminate: () => setDrag(null),
        }),
      ),
    [items, rowHeight],
  );

  const target = drag ? dropIndex(drag.from, drag.dy, rowHeight, items.length) : -1;
  const shift = (i: number) => {
    if (!drag || i === drag.from) return drag ? drag.dy : 0;
    if (drag.from < i && i <= target) return -rowHeight;
    if (target <= i && i < drag.from) return rowHeight;
    return 0;
  };

  return (
    <View>
      {items.map((item, i) => (
        <Row key={keyOf(item)} style={{ height: rowHeight, transform: [{ translateY: shift(i) }], zIndex: drag?.from === i ? 1 : 0 }}>
          <View style={{ flex: 1 }}>{renderRow(item)}</View>
          <View
            {...responders[i].panHandlers}
            hitSlop={space.sm}
            style={{ padding: space.md }}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Mover ${labelOf(item)}`}
            accessibilityHint="Deslize para cima ou para baixo para mudar a ordem"
            accessibilityActions={[{ name: 'decrement', label: 'Subir' }, { name: 'increment', label: 'Descer' }]}
            onAccessibilityAction={(e) => {
              const to = e.nativeEvent.actionName === 'decrement' ? i - 1 : i + 1;
              if (to >= 0 && to < items.length) onMove(i, to);
            }}
          >
            <Icon name="drag" color="muted" />
          </View>
        </Row>
      ))}
    </View>
  );
}
