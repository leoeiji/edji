import { useEffect, useState } from 'react';
import { shortDay } from '@/core/dates';
import { ListItem, Sheet, Stack, Text } from '@/ui';
import { sum } from '../nutrients';
import type { Entry } from '../types';
import { formatAmount } from './format';

type Recent = { day: string; entries: Entry[] };

type Props = {
  meal: string;
  load(meal: string): Promise<Recent[]>;
  onRepeat(entries: Entry[]): void;
  onClose(): void;
};

/** An empty meal, tapped: the last days it was logged, to repeat with one touch. Undo is deleting the items in its detail. */
export function RepeatSheet({ meal, load, onRepeat, onClose }: Props) {
  const [recent, setRecent] = useState<Recent[] | null>(null);
  useEffect(() => {
    load(meal).then(setRecent);
  }, [load, meal]);
  return (
    <Sheet title={meal} onClose={onClose}>
      <Stack gap="md">
        <Text variant="label" color="muted">
          Repetir de outro dia
        </Text>
        {recent?.length === 0 && (
          <Text variant="caption" color="muted">
            Ainda não há {meal.toLowerCase()} anotado em outros dias. Conte ao Edji o que comeu.
          </Text>
        )}
        {recent?.map((r) => (
          <ListItem
            key={r.day}
            title={r.entries.map((e) => e.name).join(', ')}
            titleLines={1}
            detail={shortDay(r.day)}
            trailing={<Text variant="label">{formatAmount(sum(r.entries.map((e) => e.nutrients)).total.kcal ?? 0)} kcal</Text>}
            accessibilityHint="Repete na hora"
            onPress={() => onRepeat(r.entries)}
          />
        ))}
        <Text variant="caption" color="muted">
          Tocar repete na hora. Para desfazer, apague os itens no detalhe da refeição.
        </Text>
      </Stack>
    </Sheet>
  );
}
