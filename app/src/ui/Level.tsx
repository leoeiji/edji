import { Pressable, View } from 'react-native';
import { radius, useTheme } from '@/theme';
import { IconButton } from './IconButton';
import { Row, Stack } from './layout';
import { Text } from './Text';

type Props = {
  label: string;
  /** 0 to 100, a multiple of [step]. */
  value: number;
  onChange(value: number): void;
  /** What the ends mean, under the steps. */
  low: string;
  high: string;
  step?: number;
};

const STEP_HEIGHT = 14;

/**
 * A level from 0% to 100% in steps, like a meter: tap a step to jump there,
 * or − and + to move one. One tone, filled up to the value (ADR 0014 charts).
 * TalkBack reads it as adjustable, with swipe up and down.
 */
export function Level({ label, value, onChange, low, high, step = 10 }: Props) {
  const t = useTheme();
  const steps = Math.round(100 / step);
  const filled = Math.round(value / step);
  const set = (v: number) => {
    const next = Math.min(100, Math.max(0, v));
    if (next !== value) onChange(next);
  };

  return (
    <Stack gap="xs">
      <Row justify="space-between" align="baseline">
        <Text variant="label">{label}</Text>
        <Text variant="label" tabular>{`${value}%`}</Text>
      </Row>
      <Row gap="sm">
        <IconButton icon="minus" label={`Menos ${label.toLowerCase()}`} onPress={() => set(value - step)} disabled={value <= 0} size={36} />
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: 100, now: value, text: `${value}%` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? step : -step))}
          style={{ flex: 1, flexDirection: 'row', gap: 3 }}
        >
          {Array.from({ length: steps }, (_, i) => (
            <Pressable
              key={i}
              onPress={() => set(i + 1 === filled ? i * step : (i + 1) * step)}
              hitSlop={{ top: 14, bottom: 14 }}
              importantForAccessibility="no"
              style={{ flex: 1, height: STEP_HEIGHT, borderRadius: radius.corner / 2, backgroundColor: i < filled ? t.accent : t.bg }}
            />
          ))}
        </View>
        <IconButton icon="plus" label={`Mais ${label.toLowerCase()}`} onPress={() => set(value + step)} disabled={value >= 100} size={36} />
      </Row>
      <Row justify="space-between" align="flex-start" gap="md">
        <Text variant="caption" color="muted" grow>
          {low}
        </Text>
        <Text variant="caption" color="muted" align="right" grow>
          {high}
        </Text>
      </Row>
    </Stack>
  );
}
