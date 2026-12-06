import { View } from 'react-native';
import { space, useTheme } from '@/theme';
import { Row, Stack, Text, Touchable } from '@/ui';
import type { DiaryRow } from '../stats';
import { formatAmount } from './format';

type Props = { rows: DiaryRow[]; onOpen(row: DiaryRow): void };

/**
 * The day's meals as a dense list (Figma 5i · A1): a logged meal says what
 * was eaten and its kcal; the next one the plan expects says so; the others
 * are only their name, quiet. Tapping a logged meal opens it, an empty one
 * offers to repeat another day's.
 */
export function DiaryMeals({ rows, onOpen }: Props) {
  const t = useTheme();
  return (
    <Stack gap="xs">
      <Text variant="caption" color="muted" accessibilityRole="header" style={{ marginTop: space.sm }}>
        Refeições
      </Text>
      {rows.map((r, i) => {
        const logged = r.state === 'logged';
        const items = r.entries.map((e) => e.name).join(', ');
        const time = r.time ?? r.planTime;
        const label = `${r.meal}${time ? `, ${time}` : ''}: ${logged ? `${items}, ${formatAmount(r.total.kcal ?? 0)} kcal` : r.state === 'next' ? 'próxima, pelo plano' : 'nada anotado'}`;
        return (
          <View key={r.meal}>
            {i > 0 && <View style={{ height: 1, backgroundColor: t.surface }} />}
            <Touchable
              onPress={() => onOpen(r)}
              accessibilityLabel={label}
              accessibilityHint={logged ? 'Abre a refeição' : 'Repetir de outro dia'}
              style={{ minHeight: 56, justifyContent: 'center', paddingVertical: space.sm }}
            >
              <Row gap="md">
                <Stack gap="xs" grow>
                  <Row gap="sm" align="baseline">
                    <Text variant="label" color={logged ? 'text' : 'muted'}>
                      {r.meal}
                    </Text>
                    {time && (
                      <Text variant="caption" color="muted" tabular>
                        {time}
                      </Text>
                    )}
                  </Row>
                  {logged ? (
                    <Text variant="caption" color="muted" numberOfLines={1}>
                      {items}
                    </Text>
                  ) : r.state === 'next' ? (
                    <Text variant="caption" color="muted">
                      Próxima, pelo plano
                    </Text>
                  ) : null}
                </Stack>
                <Text variant={logged ? 'label' : 'caption'} color={logged ? 'text' : 'muted'} tabular>
                  {logged ? formatAmount(r.total.kcal ?? 0) : '—'}
                </Text>
              </Row>
            </Touchable>
          </View>
        );
      })}
      <View style={{ height: 1, backgroundColor: t.surface }} />
    </Stack>
  );
}
