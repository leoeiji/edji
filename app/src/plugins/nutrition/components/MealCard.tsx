import { StyleSheet, View } from 'react-native';
import { space, useTheme } from '@/theme';
import { Card, Row, Stack, Text } from '@/ui';
import type { MealProps } from '../cards';
import { formatAmount } from './format';

/**
 * One meal with each item, read-only: what the chat shows after logging
 * (Figma 5.19.1). The rows look like the meal's detail screen, without taps.
 */
export function MealCard({ meal, time, items }: MealProps) {
  const t = useTheme();
  return (
    <Card gap="xs" style={{ paddingVertical: space.xs }}>
      <Row gap="sm" align="flex-end" style={{ paddingTop: space.sm }}>
        <Text variant="label">{meal}</Text>
        {time && (
          <Text variant="caption" color="muted">
            {time}
          </Text>
        )}
      </Row>
      {items.map((item, i) => (
        <View key={i}>
          {i > 0 && <View style={{ height: 1, backgroundColor: t.bg }} />}
          <Row gap="md" style={styles.row}>
            <Stack gap="xs" grow>
              <Text variant="label" numberOfLines={1}>
                {item.name}
              </Text>
              {item.detail ? (
                <Text variant="caption" color="muted" numberOfLines={1}>
                  {item.detail}
                </Text>
              ) : null}
            </Stack>
            <Stack gap="xs" style={{ alignItems: 'flex-end' }}>
              <Text variant="label" tabular>
                {item.kcal === null ? '—' : formatAmount(item.kcal)}
              </Text>
              <Text variant="caption" color="muted">
                kcal
              </Text>
            </Stack>
          </Row>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({ row: { minHeight: 72, alignItems: 'center' } });
