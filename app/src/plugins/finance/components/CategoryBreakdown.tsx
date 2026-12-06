import { StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '@/theme';
import { Chip, Row, Stack, Text, Touchable } from '@/ui';
import type { CategorySlice } from '../insights';
import { formatBRLRounded } from '../money';
import { shadeOf } from './shades';

type Props = {
  categories: CategorySlice[];
  /** Days of the month already lived; the rest of each strip is outlined. */
  daysPassed: number;
  onOpen(category: CategorySlice): void;
  onCategorize(): void;
};

const BAR = 14;
const CELL = 8;

/**
 * Where the day-to-day money went: one stacked bar, then each category with
 * its share and a strip of the month's days, filled on the days it showed up
 * (darker on its heaviest days). "Sem categoria" is dashed, with Categorizar.
 */
export function CategoryBreakdown({ categories, daysPassed, onOpen, onCategorize }: Props) {
  const t = useTheme();
  const swatch = (c: CategorySlice, i: number, style: object) =>
    c.uncategorized
      ? [style, { borderWidth: 1.5, borderStyle: 'dashed' as const, borderColor: t.accent }]
      : [style, { backgroundColor: t.accent, opacity: shadeOf(i) }];

  return (
    <>
      <View style={styles.stack} accessibilityLabel="Parte de cada categoria no dia a dia">
        {categories.map((c, i) => (
          <View key={c.key} style={[swatch(c, i, { height: BAR }), { flex: c.share }]} />
        ))}
      </View>
      {categories.map((c, i) => (
        <Touchable
          key={c.key}
          onPress={() => onOpen(c)}
          accessibilityLabel={`${c.name}, ${formatBRLRounded(c.cents)}, ${Math.round(c.share * 100)}%`}
          accessibilityHint="Abrir a categoria"
        >
          <Stack gap="sm">
            <Row gap="md">
              <View style={swatch(c, i, styles.key)} />
              <Text variant="label" grow numberOfLines={1}>
                {c.name}
              </Text>
              <Text variant="label" tabular>
                {formatBRLRounded(c.cents)}
              </Text>
            </Row>
            <Row gap="sm">
              <Text variant="caption" color="muted" grow>
                {c.uncategorized ? (c.count === 1 ? '1 registro' : `${c.count} registros`) : c.count === 1 ? '1 compra' : `${c.count} compras`} ·{' '}
                {Math.round(c.share * 100)}%
              </Text>
              {c.uncategorized && <Chip label="Categorizar" selected={false} onPress={onCategorize} />}
            </Row>
            <View style={styles.strip} importantForAccessibility="no-hide-descendants">
              {c.days.map((level, d) => (
                <View
                  key={d}
                  style={[
                    styles.cell,
                    d + 1 > daysPassed
                      ? { borderWidth: 1, borderColor: t.muted, opacity: 0.35 }
                      : level === 0
                        ? { backgroundColor: t.bg }
                        : { backgroundColor: t.accent, opacity: level === 2 ? 1 : 0.5 },
                  ]}
                />
              ))}
            </View>
          </Stack>
        </Touchable>
      ))}
      <Text variant="caption" color="muted">
        Cada quadradinho é um dia do mês: cheio quando a categoria teve gasto, mais escuro nos dias mais pesados.
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  stack: { flexDirection: 'row', gap: 2, borderRadius: BAR / 2, overflow: 'hidden' },
  key: { width: 12, height: 12, borderRadius: radius.corner / 2 },
  strip: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs },
  cell: { width: CELL, height: CELL, borderRadius: radius.corner / 3 },
});
