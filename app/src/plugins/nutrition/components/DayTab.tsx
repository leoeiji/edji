import { shortDay } from '@/core/dates';
import { IconButton, Row, Stack, Text } from '@/ui';
import type { DayView, MealRow } from '../stats';
import { MealList } from './MealList';
import { Summary } from './Summary';

type Props = {
  view: DayView;
  isToday: boolean;
  onShift(by: number): void;
  onOpen(row: MealRow): void;
};

/** Hoje: the same blocks every day, in the same place; only the numbers change. */
export function DayTab({ view, isToday, onShift, onOpen }: Props) {
  return (
    <Stack gap="lg">
      <Row justify="space-between">
        <IconButton icon="left" label="Dia anterior" role="bare" onPress={() => onShift(-1)} />
        <Text variant="label">{shortDay(view.day)}</Text>
        <IconButton icon="right" label="Próximo dia" role="bare" onPress={() => onShift(1)} disabled={isToday} />
      </Row>
      <Summary total={view.total} goals={view.goals} />
      <MealList rows={view.rows} onOpen={onOpen} />
      <Text variant="caption" color="muted">
        Para anotar, conte ao Edji pelo botão lateral ou pelo chat: “almocei arroz, feijão e frango”.
      </Text>
    </Stack>
  );
}
