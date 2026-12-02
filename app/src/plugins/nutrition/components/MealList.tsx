import { View } from 'react-native';
import { space, useTheme } from '@/theme';
import { Card, Row, Stack, Text, Touchable } from '@/ui';
import type { MealRow } from '../stats';
import { formatAmount } from './format';

type Props = { rows: MealRow[]; onOpen(row: MealRow): void };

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
        const items = r.entries.map((e) => e.name).join(', ');
        const kcal = r.entries.length ? formatAmount(r.total.kcal ?? 0) : '—';
        const goal = r.goalKcal !== null ? `de ${formatAmount(r.goalKcal)}` : r.meal === 'Fora do plano' ? 'sem meta' : ' ';
        return (
          <View key={r.meal}>
            {i > 0 && <View style={{ height: 1, backgroundColor: t.bg }} />}
            <Touchable
              onPress={() => onOpen(r)}
              accessibilityRole="button"
              accessibilityLabel={`${r.meal}: ${r.entries.length ? `${items}, ${kcal} kcal` : 'nada anotado'}`}
              style={{ minHeight: 72, justifyContent: 'center' }}
            >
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
                  <Text variant="caption" color={r.entries.length ? 'text' : 'muted'} numberOfLines={1}>
                    {r.entries.length ? items : 'Nada anotado'}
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
            </Touchable>
          </View>
        );
      })}
    </Card>
  );
}
