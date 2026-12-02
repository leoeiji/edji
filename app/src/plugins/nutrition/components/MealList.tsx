import { StyleSheet, View } from 'react-native';
import { space, useTheme } from '@/theme';
import { Card, Row, Stack, Text, Touchable } from '@/ui';
import type { MealLine } from '../cards';
import { OUTSIDE_PLAN } from '../types';
import { formatAmount } from './format';

type Props = {
  rows: MealLine[];
  /** Absent in a chat screen, where the rows only show. */
  onOpen?(index: number): void;
};

/**
 * Every meal of the day in the plan's order, then "Fora do plano": empty ones
 * stay, with "Nada anotado", so the list never changes shape. Each row has the
 * same height: what was eaten fits one line.
 */
export function MealList({ rows, onOpen }: Props) {
  const t = useTheme();
  return (
    <Card gap="xs" style={{ paddingVertical: space.xs }}>
      {rows.map((r, i) => {
        const kcal = r.kcal !== null ? formatAmount(r.kcal) : '—';
        const goal = r.goalKcal !== null ? `de ${formatAmount(r.goalKcal)}` : r.meal === OUTSIDE_PLAN ? 'sem meta' : ' ';
        const label = `${r.meal}: ${r.items ? `${r.items}, ${kcal} kcal` : 'nada anotado'}`;
        const body = (
          <Row gap="md">
            <Stack gap="xs" grow>
              <Row gap="sm" align="flex-end">
                <Text variant="label">{r.meal}</Text>
                {r.time && (
                  <Text variant="caption" color="muted">
                    {r.time}
                  </Text>
                )}
              </Row>
              <Text variant="caption" color={r.items ? 'text' : 'muted'} numberOfLines={1}>
                {r.items || 'Nada anotado'}
              </Text>
            </Stack>
            <Stack gap="xs" style={{ width: 76, alignItems: 'flex-end' }}>
              <Text variant="label" tabular>
                {kcal}
              </Text>
              <Text variant="caption" color="muted">
                {goal}
              </Text>
            </Stack>
          </Row>
        );
        return (
          <View key={r.meal}>
            {i > 0 && <View style={{ height: 1, backgroundColor: t.bg }} />}
            {onOpen ? (
              <Touchable onPress={() => onOpen(i)} accessibilityRole="button" accessibilityLabel={label} style={styles.row}>
                {body}
              </Touchable>
            ) : (
              <View accessible accessibilityLabel={label} style={styles.row}>
                {body}
              </View>
            )}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({ row: { minHeight: 72, justifyContent: 'center' } });
