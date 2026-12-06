import { useState } from 'react';
import { View } from 'react-native';
import { shortDay } from '@/core/dates';
import { useTheme } from '@/theme';
import { BackLink, Button, Confirm, Icon, ListItem, Row, Sheet, Stack, Text } from '@/ui';
import { entryQuantity } from '../cards';
import type { MealRow } from '../stats';
import type { Entry } from '../types';
import { Macros } from './DayNumbers';
import { formatAmount } from './format';

type Props = {
  day: string;
  row: MealRow;
  /** The day's meals, to move this one to another. */
  meals: string[];
  onBack(): void;
  onEdit(entry: Entry): void;
  onMove(meal: string): void;
  onDelete(): void;
};

/**
 * One meal as a property sheet (Figma 5i · A2): its macros in a line, then
 * each item with how much and its kcal. Tapping an item corrects it; the
 * meal itself can move to another meal or be deleted.
 */
export function MealPage({ day, row, meals, onBack, onEdit, onMove, onDelete }: Props) {
  const t = useTheme();
  const [moving, setMoving] = useState(false);
  const line = <View style={{ height: 1, backgroundColor: t.surface }} />;
  return (
    <>
      <BackLink label="Hoje" onPress={onBack} />
      <Stack gap="xs">
        <Text variant="title">{row.meal}</Text>
        <Text variant="caption" color="muted">
          {[shortDay(day), row.time, `${formatAmount(row.total.kcal ?? 0)} kcal`].filter(Boolean).join(' · ')}
        </Text>
      </Stack>
      <Stack gap="md">
        {line}
        <Macros total={row.total} goals={null} />
        {line}
      </Stack>
      <Stack gap="xs">
        <Text variant="caption" color="muted" accessibilityRole="header">
          Itens · {row.entries.length}
        </Text>
        {row.entries.map((e, i) => (
          <View key={e.id}>
            {i > 0 && line}
            <ListItem
              title={e.name}
              titleLines={1}
              detail={entryQuantity(e)}
              trailing={
                <Text tabular>{e.nutrients.kcal === null ? '—' : formatAmount(e.nutrients.kcal)}</Text>
              }
              onPress={() => onEdit(e)}
              accessibilityHint="Corrigir a quantidade ou apagar"
            />
          </View>
        ))}
        {line}
      </Stack>
      <Row gap="sm">
        <Button label="Mover" role="secondary" size="sm" onPress={() => setMoving(true)} accessibilityHint="Passa a refeição inteira para outra" />
        <Confirm label="Apagar" size="sm" question={`Apagar ${row.meal.toLowerCase()} com ${row.entries.length} ${row.entries.length === 1 ? 'item' : 'itens'}?`} onConfirm={onDelete} />
      </Row>
      <Text variant="caption" color="muted">
        Toque num item para mudar a quantidade.
      </Text>
      {moving && (
        <Sheet title={`Mover ${row.meal.toLowerCase()} para`} onClose={() => setMoving(false)}>
          <Stack gap="xs">
            {meals
              .filter((m) => m !== row.meal)
              .map((m) => (
                <ListItem
                  key={m}
                  title={m}
                  trailing={<Icon name="right" size={18} color="muted" />}
                  onPress={() => {
                    setMoving(false);
                    onMove(m);
                  }}
                />
              ))}
          </Stack>
        </Sheet>
      )}
    </>
  );
}
