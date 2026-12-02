import { shortDay } from '@/core/dates';
import { BackLink, Card, Row, Stack, Text, Touchable } from '@/ui';
import { sum } from '../nutrients';
import type { MealRow } from '../stats';
import type { Entry } from '../types';
import { formatAmount } from './format';
import { Summary } from './Summary';

type Props = { day: string; row: MealRow; onBack(): void; onEdit(entry: Entry): void };

/** "100 g · 4 colheres · porção suposta". */
function quantity(e: Entry): string {
  const parts = [e.grams !== null ? `${formatAmount(e.grams)} g` : null, e.portion, e.assumed ? 'porção suposta' : null, e.source === 'estimate' ? 'estimado' : null];
  return parts.filter(Boolean).join(' · ') || 'sem quantidade';
}

/** One meal: its numbers against the plan's estimate for it, then each item; tapping one corrects or deletes it. */
export function MealDetail({ day, row, onBack, onEdit }: Props) {
  const { total } = sum(row.entries.map((e) => e.nutrients));
  const goals = row.goalKcal !== null ? { kcal: row.goalKcal, protein: null, carbs: null, fat: null, fiber: null } : null;
  return (
    <Stack gap="lg">
      <BackLink label="Hoje" onPress={onBack} />
      <Row justify="space-between" align="flex-end">
        <Text variant="title">{row.meal}</Text>
        <Text variant="caption" color="muted">
          {shortDay(day)}
          {row.time ? ` · ${row.time}` : ''}
        </Text>
      </Row>
      <Summary total={total} goals={goals} kcalNote={goals ? `de ${formatAmount(row.goalKcal!)} kcal, estimado` : 'kcal'} />
      <Card gap="md">
        {row.entries.map((e) => (
          <Touchable key={e.id} onPress={() => onEdit(e)} accessibilityRole="button" accessibilityHint="Corrigir ou apagar" style={{ gap: 4 }}>
            <Row justify="space-between">
              <Text variant="label" grow numberOfLines={1}>
                {e.name}
              </Text>
              <Text variant="label" tabular>
                {e.nutrients.kcal === null ? '—' : `${formatAmount(e.nutrients.kcal)} kcal`}
              </Text>
            </Row>
            <Text variant="caption" color="muted">
              {quantity(e)}
            </Text>
          </Touchable>
        ))}
      </Card>
      <Text variant="caption" color="muted">
        Toque num item para corrigir a quantidade ou a refeição. Também dá para dizer ao Edji: “foram 3 ovos, não 2”.
      </Text>
    </Stack>
  );
}
