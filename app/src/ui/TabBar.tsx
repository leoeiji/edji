import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { space, speakerCorners, TOUCH, useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useReducedMotion, useTabPill } from './useTabPill';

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

  const { measure, landed, x, y, stretch, shown, pop } = useTabPill(activeKey, reduced);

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
