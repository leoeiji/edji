import { View } from 'react-native';
import { useTheme } from '@/theme';
import { Row, Stack } from './layout';
import { Text } from './Text';

const HEIGHT = 12;

/** How much of a whole, from 0 to 1, with its name and value above. */
export function ShareBar({ label, value, share }: { label: string; value: string; share: number }) {
  const t = useTheme();
  return (
    <Stack gap="sm">
      <ValueRow label={label} value={value} />
      <View style={{ height: HEIGHT, backgroundColor: t.bg, borderTopRightRadius: HEIGHT / 2, borderBottomRightRadius: HEIGHT / 2, overflow: 'hidden' }}>
        <View
          style={{ width: `${Math.max(1, share * 100)}%`, height: HEIGHT, backgroundColor: t.accent, borderTopRightRadius: HEIGHT / 2, borderBottomRightRadius: HEIGHT / 2 }}
        />
      </View>
    </Stack>
  );
}

/**
 * Progress against a goal that sits at a fixed point ([goalAt], 0.8 by
 * default), marked by a tick: going past the goal fills beyond it without
 * changing the layout. [share] from 0 to 1 of the whole track; no tick when
 * there is no goal.
 */
export function GoalBar({ share, goalAt, label }: { share: number; goalAt: number | null; label: string }) {
  const t = useTheme();
  const round = 5;
  return (
    <View accessible accessibilityLabel={label} style={{ flex: 1, height: 18, justifyContent: 'center' }}>
      <View style={{ height: 10, backgroundColor: t.bg, borderTopRightRadius: round, borderBottomRightRadius: round, overflow: 'hidden' }}>
        {share > 0 && (
          <View style={{ width: `${Math.max(2, share * 100)}%`, height: 10, backgroundColor: t.accent, borderTopRightRadius: round, borderBottomRightRadius: round }} />
        )}
      </View>
      {goalAt !== null && <View style={{ position: 'absolute', left: `${goalAt * 100}%`, width: 3, marginLeft: -1, top: 0, bottom: 0, backgroundColor: t.accent }} />}
    </View>
  );
}

/** A bar from the middle: filled to the right when it rose, outlined to the left when it fell, none when it stayed. [size] from 0 to 1. */
export function DivergingBar({ up, size }: { up: boolean; size: number }) {
  const t = useTheme();
  const width = `${Math.max(2, size * 50)}%` as const;
  const round = HEIGHT / 2;
  return (
    <View style={{ height: HEIGHT + 2, justifyContent: 'center' }}>
      <View style={{ position: 'absolute', left: '50%', width: 2, top: 0, bottom: 0, backgroundColor: t.muted }} />
      {size > 0 && <View
        style={[
          { position: 'absolute', height: HEIGHT, width },
          up
            ? { left: '50%', backgroundColor: t.accent, borderTopRightRadius: round, borderBottomRightRadius: round }
            : { right: '50%', borderWidth: 2, borderColor: t.accent, borderTopLeftRadius: round, borderBottomLeftRadius: round },
        ]}
      />}
    </View>
  );
}

/** Two parts side by side, filled and outlined, each as a share of the widest row. */
export function SplitBar({ first, second }: { first: number; second: number }) {
  const t = useTheme();
  const round = HEIGHT / 2;
  return (
    <Row gap="xs" style={{ height: HEIGHT + 2 }}>
      {first > 0 && <View style={{ flexBasis: `${first * 97}%`, height: HEIGHT, backgroundColor: t.accent }} />}
      {second > 0 && (
        <View style={{ flexBasis: `${second * 97}%`, height: HEIGHT, borderWidth: 2, borderColor: t.accent, borderTopRightRadius: round, borderBottomRightRadius: round }} />
      )}
    </Row>
  );
}

/** The key of a chart color; outlined when the bar is. */
export function Legend({ color, label, outlined, value }: { color: string; label: string; outlined?: boolean; /** On the right, as in a table. */ value?: string }) {
  const t = useTheme();
  return (
    <Row gap="xs">
      <View style={{ width: HEIGHT, height: HEIGHT, borderRadius: 4, borderWidth: outlined ? 2 : 0, borderColor: t.accent, backgroundColor: outlined ? 'transparent' : color }} />
      <Text variant="caption" color="muted" grow={value !== undefined} numberOfLines={1}>
        {label}
      </Text>
      {value !== undefined && (
        <Text variant="label" tabular>
          {value}
        </Text>
      )}
    </Row>
  );
}

/** A name and its number, aligned in a column. */
export function ValueRow({ label, value, quiet }: { label: string; value: string; quiet?: boolean }) {
  return (
    <Row gap="md" align="baseline">
      <Text variant={quiet ? 'caption' : 'body'} color={quiet ? 'muted' : 'text'} grow numberOfLines={1}>
        {label}
      </Text>
      <Text variant={quiet ? 'caption' : 'label'} color={quiet ? 'muted' : 'text'} tabular>
        {value}
      </Text>
    </Row>
  );
}

/** Parts of one whole side by side, each in its own color (ADR 0014: one hue per category). Parts at zero are left out. */
export function StackBar({ parts }: { parts: { key: string; value: number; color: string }[] }) {
  const t = useTheme();
  const shown = parts.filter((p) => p.value > 0);
  return (
    <View style={{ height: HEIGHT, flexDirection: 'row', gap: 2, borderRadius: HEIGHT / 2, overflow: 'hidden', backgroundColor: shown.length ? undefined : t.surface }}>
      {shown.map((p) => (
        <View key={p.key} style={{ flex: p.value, backgroundColor: p.color }} />
      ))}
    </View>
  );
}

/** A thin line filled to [share] (0 to 1): one number against its goal, without a tick (Nutrição · Diário). */
export function ThinBar({ share, label }: { share: number; label: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={label} style={{ height: 4, borderRadius: 2, backgroundColor: t.surface, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(1, Math.min(1, share) * 100)}%`, height: 4, borderRadius: 2, backgroundColor: t.accent }} />
    </View>
  );
}
