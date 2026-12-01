import { StyleSheet, View } from 'react-native';
import { formatTokensShort } from '@/core/usageFormat';
import { radius, space, useTheme } from '@/theme';
import { Legend, Row, Stack, Text } from '@/ui';
import type { DayTokens } from '../insights';

const CHART_HEIGHT = 110;

/** One stacked bar per day (fresh input, cached input, output), drawn with views: the app has no SVG. */
export function DailyChart({ days }: { days: DayTokens[] }) {
  const t = useTheme();
  const max = Math.max(1, ...days.map((d) => d.fresh + d.cache + d.output));
  return (
    <Stack>
      <View style={styles.bars}>
        {days.map((d) => {
          const total = d.fresh + d.cache + d.output;
          if (total === 0) return <View key={d.day} style={[styles.empty, { backgroundColor: t.dataSecond }]} />;
          return (
            <View
              key={d.day}
              accessible
              accessibilityLabel={`Dia ${d.day}: ${formatTokensShort(total)} tokens`}
              style={[styles.bar, { height: Math.max(2, (total / max) * CHART_HEIGHT) }]}
            >
              <View style={{ flex: d.output, backgroundColor: t.dataThird, borderColor: t.accent, borderWidth: d.output > 0 ? 1 : 0 }} />
              <View style={{ flex: d.cache, backgroundColor: t.dataSecond }} />
              <View style={{ flex: d.fresh, backgroundColor: t.accent }} />
            </View>
          );
        })}
      </View>
      <Row justify="space-between">
        {[1, 8, 15, 22, days.length].map((d) => (
          <Text key={d} variant="caption" color="muted" tabular>
            {d}
          </Text>
        ))}
      </Row>
      <Row gap="md" wrap>
        <Legend color={t.accent} label="Entrada" />
        <Legend color={t.dataSecond} label="Entrada do cache" />
        <Legend color={t.dataThird} label="Saída" />
      </Row>
    </Stack>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: CHART_HEIGHT },
  bar: { flex: 1, gap: 1, borderTopLeftRadius: space.xs, borderTopRightRadius: space.xs, overflow: 'hidden' },
  empty: { flex: 1, height: 2, borderRadius: radius.corner },
});
