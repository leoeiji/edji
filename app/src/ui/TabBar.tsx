import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { space, speakerCorners, TOUCH, useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type TabItem = { key: string; label: string; icon: IconName };

type Props = {
  items: TabItem[];
  /** The lit item; null when the screen is not on the bar. */
  activeKey: string | null;
  onPress(key: string): void;
  /** A long press anywhere on the bar, like editing which items it has. */
  onLongPress?(): void;
  /** TalkBack's hint for the long press. */
  longPressHint?: string;
};

/** Height of the bar, above the system navigation inset. */
export const TAB_BAR_HEIGHT = 64;

const PILL = { width: 56, height: 32 };

/** How close the sliding pill must be to its item for the icon to light up. */
const ARRIVED_DP = 6;

/** Where an item's pill slot sits in the bar: the item's place in the bar plus the slot's place in the item. */
type Slot = { x: number; y: number };

export type PillMove = 'hide' | 'jump' | 'appear' | 'slide';

/**
 * How the pill gets to the lit item. It slides only from another item; the
 * first time, or after no item was lit, it appears in place, and with reduced
 * motion it jumps.
 */
export function pillMove(placed: boolean, reduced: boolean, lit: boolean): PillMove {
  if (!lit) return 'hide';
  if (reduced) return 'jump';
  return placed ? 'slide' : 'appear';
}

/** Whether the person asked the system for less motion; follows the setting while mounted. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => live && setReduced(r));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/**
 * The bottom bar (ADR 0023): a 2 px line on top, like the side panel's
 * divider; the lit item gets the person's pill (straight corner at the bottom
 * right), the others are muted.
 *
 * There is one pill for the whole bar, always in `accent`, that slides to the
 * lit item with a spring and stretches on the way; the icon it lands on lights
 * up and pops.
 * With reduced motion the pill only jumps. A single pill that never changes
 * color also keeps its corners: lighting a transparent pill per item lost the
 * radii on Android.
 */
export function TabBar({ items, activeKey, onPress, onLongPress, longPressHint }: Props) {
  const t = useTheme();
  const reduced = useReducedMotion();

  const itemAt = useRef<Record<string, Slot>>({}).current;
  const slotAt = useRef<Record<string, Slot>>({}).current;
  const [slots, setSlots] = useState<Record<string, Slot>>({});

  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const stretch = useRef(new Animated.Value(1)).current;
  const shown = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const placed = useRef(false);
  /** The item the pill is on: its icon turns `onAccent` only then, so it never shows mint on the bar's background. */
  const [landed, setLanded] = useState<string | null>(activeKey);

  const measure = (key: string, part: 'item' | 'slot') => (e: LayoutChangeEvent) => {
    const { x: lx, y: ly } = e.nativeEvent.layout;
    (part === 'item' ? itemAt : slotAt)[key] = { x: lx, y: ly };
    const item = itemAt[key];
    const slot = slotAt[key];
    if (!item || !slot) return;
    const next = { x: item.x + slot.x, y: item.y + slot.y };
    setSlots((s) => (s[key]?.x === next.x && s[key]?.y === next.y ? s : { ...s, [key]: next }));
  };

  const target = activeKey ? slots[activeKey] : undefined;

  useEffect(() => {
    const move = pillMove(placed.current, reduced, target !== undefined);
    placed.current = move !== 'hide';
    if (move === 'hide') {
      setLanded(null);
      if (reduced) shown.setValue(0);
      else Animated.timing(shown, { toValue: 0, duration: 120, useNativeDriver: true }).start();
      return;
    }
    const to = target!;
    if (move !== 'slide') {
      x.setValue(to.x);
      y.setValue(to.y);
      stretch.setValue(1);
      pop.setValue(1);
      setLanded(activeKey);
      if (move === 'jump') return shown.setValue(1);
      shown.setValue(0);
      Animated.spring(shown, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
      return;
    }
    setLanded(null);
    let arrived = false;
    const land = () => {
      if (arrived) return;
      arrived = true;
      x.removeListener(watch);
      setLanded(activeKey);
      pop.setValue(0.8);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 14 }).start();
    };
    const watch = x.addListener(({ value }) => Math.abs(value - to.x) < ARRIVED_DP && land());
    const slide = Animated.parallel([
      Animated.spring(x, { toValue: to.x, useNativeDriver: true, speed: 16, bounciness: 7 }),
      Animated.spring(y, { toValue: to.y, useNativeDriver: true, speed: 16, bounciness: 7 }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1.3, duration: 90, useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 10 }),
      ]),
    ]);
    slide.start(land);
    return () => {
      x.removeListener(watch);
      slide.stop();
    };
  }, [target?.x, target?.y, reduced]); // the slot moves, not the object

  return (
    <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: t.bg, borderTopColor: t.surface }]}>
      <Animated.View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[
          styles.pill,
          styles.floating,
          { backgroundColor: t.accent, opacity: shown },
          speakerCorners('you', PILL.height / 2),
          {
            transform: [
              { translateX: x },
              { translateY: y },
              { scaleX: stretch },
              { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
            ],
          },
        ]}
      />
      {items.map((item) => {
        const active = item.key === activeKey;
        const lit = active && item.key === landed;
        return (
          <Pressable
            key={item.key}
            onPress={() => onPress(item.key)}
            onLongPress={onLongPress}
            delayLongPress={400}
            onLayout={measure(item.key, 'item')}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            accessibilityHint={onLongPress ? longPressHint : undefined}
            style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}
          >
            <Animated.View onLayout={measure(item.key, 'slot')} style={[styles.pill, lit && { transform: [{ scale: pop }] }]}>
              <Icon name={item.icon} color={lit ? 'onAccent' : 'muted'} />
            </Animated.View>
            <Text variant="tab" color={active ? 'text' : 'muted'} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', height: TAB_BAR_HEIGHT, borderTopWidth: 2, paddingHorizontal: space.sm },
  item: { flex: 1, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', gap: 2 },
  pill: { ...PILL, alignItems: 'center', justifyContent: 'center' },
  floating: { position: 'absolute', left: 0, top: 0 },
});
