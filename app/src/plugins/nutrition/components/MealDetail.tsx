import { shortDay } from '@/core/dates';
import { BackLink, Card, Confirm, Row, Stack, Text } from '@/ui';
import { sum } from '../nutrients';
import type { MealRow } from '../stats';
import type { Entry } from '../types';
import { formatAmount } from './format';
import { Summary } from './Summary';

type Props = { day: string; row: MealRow; onBack(): void; onDelete(entry: Entry): void };

/** "100 g · 4 colheres · porção suposta". */
function quantity(e: Entry): string {
  const parts = [e.grams !== null ? `${formatAmount(e.grams)} g` : null, e.portion, e.assumed ? 'porção suposta' : null, e.source === 'estimate' ? 'estimado' : null];
  return parts.filter(Boolean).join(' · ') || 'sem quantidade';
}

/** One meal: its numbers against the plan's estimate for it, then each item, which can be removed. */
export function MealDetail({ day, row, onBack, onDelete }: Props) {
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
          <Stack key={e.id} gap="xs">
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
            <Confirm size="sm" label="Apagar" question={`Apagar ${e.name} de ${row.meal.toLowerCase()}?`} onConfirm={() => onDelete(e)} />
          </Stack>
        ))}
      </Card>
      <Text variant="caption" color="muted">
        Para corrigir uma quantidade, diga ao Edji: “foram 3 ovos, não 2”.
      </Text>
    </Stack>
  );
}
