import { clock } from '@/core/dates';
import { ListItem, Text } from '@/ui';
import { hasTime } from '../insights';
import { formatBRL, shortWeekday } from '../money';
import type { Transaction } from '../transaction';

/** The month's biggest day-to-day purchases; tapping one picks its category. */
export function BiggestList({ items, onPick }: { items: Transaction[]; onPick(tx: Transaction): void }) {
  return items.map((tx) => (
    <ListItem
      key={tx.id}
      title={tx.description}
      titleLines={1}
      detail={[tx.category ?? 'Sem categoria', shortWeekday(tx.occurredAt), hasTime(tx) ? clock(tx.occurredAt) : null].filter(Boolean).join(' · ')}
      trailing={
        <Text variant="label" tabular>
          {formatBRL(tx.amountCents)}
        </Text>
      }
      onPress={() => onPick(tx)}
      accessibilityHint="Escolher a categoria"
    />
  ));
}
