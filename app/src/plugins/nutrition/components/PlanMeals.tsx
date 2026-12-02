import { View } from 'react-native';
import { useTheme } from '@/theme';
import { Card, Row, Stack, Text } from '@/ui';
import { NUTRIENT_LABEL, NUTRIENT_UNIT, NUTRIENTS, type Plan } from '../types';
import { formatAmount } from './format';

/** The plan's goals in a 2 × 2 grid under the kcal, with where they came from. Missing goals say so. */
export function PlanGoals({ plan }: { plan: Plan }) {
  const g = plan.goals;
  const cell = (k: (typeof NUTRIENTS)[number]) => (
    <Stack gap="xs" grow key={k}>
      <Text variant="caption" color="muted">
        {k === 'fiber' ? 'Fibra, mínimo' : NUTRIENT_LABEL[k]}
      </Text>
      <Text variant="speech">{g[k] === null ? 'sem meta' : `${formatAmount(g[k]!)} ${NUTRIENT_UNIT[k]}`}</Text>
    </Stack>
  );
  return (
    <Card gap="lg">
      <Row gap="sm" align="flex-end">
        <Text variant="display">{g.kcal === null ? '—' : formatAmount(g.kcal)}</Text>
        <Text variant="caption" color="muted">
          kcal por dia
        </Text>
      </Row>
      <Row gap="md">
        {cell('protein')}
        {cell('carbs')}
      </Row>
      <Row gap="md">
        {cell('fat')}
        {cell('fiber')}
      </Row>
      <Text variant="caption" color="muted">
        {plan.label}
        {plan.startsOn ? `, valendo desde ${plan.startsOn.split('-').reverse().join('/')}` : ''}.
      </Text>
    </Card>
  );
}

/** The plan's meals, in order, with the app's estimate of each (the PDF rarely has it). */
export function PlanMeals({ plan }: { plan: Plan }) {
  const t = useTheme();
  return (
    <Card gap="xs">
      {plan.meals.map((m, i) => (
        <View key={m.name}>
          {i > 0 && <View style={{ height: 1, backgroundColor: t.bg }} />}
          <Row gap="md" style={{ minHeight: 72 }}>
            <Stack gap="xs" grow>
              <Row gap="sm" align="flex-end">
                <Text variant="label">{m.name}</Text>
                {m.time && (
                  <Text variant="caption" color="muted">
                    {m.time}
                  </Text>
                )}
              </Row>
              <Text variant="caption" numberOfLines={1}>
                {m.description ?? 'Sem descrição'}
              </Text>
            </Stack>
            <Stack gap="xs" style={{ width: 76, alignItems: 'flex-end' }}>
              <Text variant="label" tabular>
                {m.kcal === null ? '—' : formatAmount(m.kcal)}
              </Text>
              <Text variant="caption" color="muted">
                estimado
              </Text>
            </Stack>
          </Row>
        </View>
      ))}
    </Card>
  );
}

/** The nutritionist's notes, copied from the PDF. */
export function PlanNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return (
    <Stack gap="sm">
      <Text variant="label" color="muted">
        Recados da nutri
      </Text>
      <Card gap="sm">
        {notes.map((n) => (
          <Text key={n}>{n}</Text>
        ))}
      </Card>
    </Stack>
  );
}
