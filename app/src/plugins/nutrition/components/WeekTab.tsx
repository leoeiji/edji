import { View } from 'react-native';
import { shortDay } from '@/core/dates';
import { useTheme } from '@/theme';
import { Button, Card, IconButton, Row, Stack, Text, Touchable } from '@/ui';
import type { WeekView } from '../stats';
import { formatAmount } from './format';
import { Summary } from './Summary';

type Props = { week: WeekView; isCurrent: boolean; onShift(by: number): void; onOpenDay(day: string): void; onReport(): void };

const short = (day: string) => shortDay(day).replace(/ de [a-z]+$/, '');

/**
 * Semana: the average of the closed days (ended, with something logged)
 * against the goals, the balance, then seven fixed rows, oldest first.
 */
export function WeekTab({ week, isCurrent, onShift, onOpenDay, onReport }: Props) {
  const t = useTheme();
  const first = week.days[0].day;
  const last = week.days[week.days.length - 1].day;
  const goals = week.days.find((d) => d.goals)?.goals ?? null;
  const b = week.balance;
  return (
    <Stack gap="lg">
      <Row justify="space-between">
        <IconButton icon="left" label="Semana anterior" role="bare" onPress={() => onShift(-1)} />
        <Text variant="label">
          {shortDay(first).split(', ')[1]} a {shortDay(last).split(', ')[1]}
        </Text>
        <IconButton icon="right" label="Próxima semana" role="bare" onPress={() => onShift(1)} disabled={isCurrent} />
      </Row>
      <Summary total={week.average} goals={goals} kcalNote={goals?.kcal != null ? `média de ${formatAmount(goals.kcal)} kcal` : 'média, sem meta'}>
        <View style={{ height: 1, backgroundColor: t.bg }} />
        <Stack gap="xs">
          <Row justify="space-between">
            <Text variant="label">Saldo da semana</Text>
            <Text variant="label" tabular>
              {b ? `${formatAmount(b.value)} kcal` : '—'}
            </Text>
          </Row>
          <Text variant="caption" color="muted">
            {b
              ? `Meta ${formatAmount(b.goal)} − anotado ${formatAmount(b.logged)}, em ${b.days} ${b.days === 1 ? 'dia fechado' : 'dias fechados'}`
              : 'Conta os dias que já terminaram, com registro e meta.'}
          </Text>
        </Stack>
      </Summary>
      <Card gap="xs">
        {week.days.map((d, i) => (
          <View key={d.day}>
            {i > 0 && <View style={{ height: 1, backgroundColor: t.bg }} />}
            <Touchable onPress={() => onOpenDay(d.day)} accessibilityRole="button" style={{ minHeight: 72, justifyContent: 'center' }}>
              <Row gap="md">
                <Stack gap="xs" grow>
                  <Text variant="label">{short(d.day)}</Text>
                  <Text variant="caption" color={d.logged ? 'text' : 'muted'} numberOfLines={1}>
                    {d.logged
                      ? `P ${formatAmount(d.total.protein ?? 0)} · C ${formatAmount(d.total.carbs ?? 0)} · G ${formatAmount(d.total.fat ?? 0)} · Fibra ${formatAmount(d.total.fiber ?? 0)}`
                      : 'Nada anotado'}
                  </Text>
                </Stack>
                <Stack gap="xs" style={{ width: 80, alignItems: 'flex-end' }}>
                  <Text variant="label" tabular>
                    {d.logged ? formatAmount(d.total.kcal ?? 0) : '—'}
                  </Text>
                  <Text variant="caption" color="muted">
                    {d.goals?.kcal != null ? `de ${formatAmount(d.goals.kcal)}` : ' '}
                  </Text>
                </Stack>
              </Row>
            </Touchable>
          </View>
        ))}
      </Card>
      <Button full role="secondary" label="Relatório para a nutri" onPress={onReport} />
    </Stack>
  );
}
