import type { ReactNode } from 'react';
import { Card, GoalBar, Row, Text } from '@/ui';
import { barShare, GOAL_AT } from '../stats';
import { NUTRIENT_LABEL, type Goals, type Nutrient, type Nutrients } from '../types';
import { formatAmount } from './format';

const MACROS: Nutrient[] = ['protein', 'carbs', 'fat', 'fiber'];

type Props = {
  total: Nutrients;
  goals: Goals | null;
  /** Replaces "de 1.860 kcal", like "média de 1.860 kcal". */
  kcalNote?: string;
  /** Rows under the bars, always the same ones on a screen (the week's balance). */
  children?: ReactNode;
};

/**
 * The day's (or the week's, or a meal's) numbers, always in the same place:
 * the kcal, then one bar per macro and fiber. The goal is a tick at a fixed
 * point, so passing it shows without moving anything. Fiber is a minimum.
 */
export function Summary({ total, goals, kcalNote, children }: Props) {
  const kcalGoal = goals?.kcal ?? null;
  const note = kcalNote ?? (kcalGoal !== null ? `de ${formatAmount(kcalGoal)} kcal` : 'kcal · sem meta');
  return (
    <Card gap="lg">
      <Row gap="sm" align="flex-end">
        <Text variant="display" tabular>
          {formatAmount(total.kcal ?? 0)}
        </Text>
        <Text variant="caption" color="muted">
          {note}
        </Text>
      </Row>
      {MACROS.map((k) => {
        const goal = goals?.[k] ?? null;
        const value = total[k];
        const label = k === 'fiber' && goal !== null ? 'Fibra mín.' : NUTRIENT_LABEL[k];
        const amountText = goal !== null ? `${formatAmount(value ?? 0)}/${formatAmount(goal)} g` : `${formatAmount(value ?? 0)} g`;
        return (
          <Row key={k} gap="md">
            <Text variant="caption" style={{ width: 92 }}>
              {label}
            </Text>
            <GoalBar share={barShare(value, goal)} goalAt={goal !== null ? GOAL_AT : null} label={`${label}: ${amountText}`} />
            <Text variant="caption" tabular align="right" style={{ width: 80 }}>
              {amountText}
            </Text>
          </Row>
        );
      })}
      {children}
    </Card>
  );
}
