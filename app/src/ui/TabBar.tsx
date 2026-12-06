import { Pressable, StyleSheet, View } from 'react-native';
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

/**
 * The bottom bar (ADR 0022): a 2 px line on top, like the side panel's
 * divider; the lit item gets the person's pill (straight corner at the bottom
 * right), the others are muted.
 */
export function TabBar({ items, activeKey, onPress, onLongPress, longPressHint }: Props) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: t.bg, borderTopColor: t.surface }]}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Pressable
            key={item.key}
            onPress={() => onPress(item.key)}
            onLongPress={onLongPress}
            delayLongPress={400}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            accessibilityHint={onLongPress ? longPressHint : undefined}
            style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}
          >
            <View style={[styles.pill, active && { backgroundColor: t.accent }, speakerCorners('you', PILL.height / 2)]}>
              <Icon name={item.icon} color={active ? 'onAccent' : 'muted'} />
            </View>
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
});
