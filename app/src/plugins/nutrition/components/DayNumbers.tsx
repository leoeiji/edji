import { Row, Stack, Text, ThinBar } from '@/ui';
import type { Goals, Nutrient, Nutrients } from '../types';
import { formatAmount } from './format';

const MACROS: [Nutrient, string][] = [
  ['protein', 'Proteína'],
  ['carbs', 'Carbo'],
  ['fat', 'Gordura'],
  ['fiber', 'Fibra'],
];

/**
 * The day in two lines (Figma 5i · A1): the kcal against the goal with one
 * thin bar, then the macros as four columns. No goal, no bar: only the sum.
 */
export function DayNumbers({ total, goals }: { total: Nutrients; goals: Goals | null }) {
  const kcal = total.kcal ?? 0;
  const goal = goals?.kcal ?? null;
  const share = goal ? Math.min(1, kcal / goal) : 0;
  return (
    <Stack gap="md">
      <Row gap="sm" align="baseline">
        <Text variant="display" tabular>
          {formatAmount(kcal)}
        </Text>
        <Text variant="caption" color="muted">
          {goal !== null ? `de ${formatAmount(goal)} kcal` : 'kcal'}
        </Text>
      </Row>
      {goal !== null && (
        <ThinBar share={share} label={`${formatAmount(kcal)} de ${formatAmount(goal)} kcal`} />
      )}
      <Macros total={total} goals={goals} />
    </Stack>
  );
}

/** Protein, carbs, fat and fiber side by side; "/120 g" when there is a goal. Fiber's goal is a minimum. */
export function Macros({ total, goals }: { total: Nutrients; goals: Goals | null }) {
  return (
    <Row gap="sm" align="flex-start">
      {MACROS.map(([k, label]) => {
        const goal = goals?.[k] ?? null;
        const value = formatAmount(total[k] ?? 0);
        return (
          <Stack key={k} gap="xs" grow accessible accessibilityLabel={`${label}: ${value}${goal !== null ? ` de ${formatAmount(goal)}` : ''} g${k === 'fiber' && goal !== null ? ', mínimo' : ''}`}>
            <Text variant="caption" color="muted">
              {label}
            </Text>
            <Text variant="label" tabular>
              {value}
              <Text variant="caption" color="muted">
                {goal !== null ? `/${formatAmount(goal)} g` : ' g'}
              </Text>
            </Text>
          </Stack>
        );
      })}
    </Row>
  );
}
