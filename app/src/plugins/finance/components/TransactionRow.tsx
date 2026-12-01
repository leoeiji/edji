import { formatWhen } from '@/core/when';
import { Stack, Tag, Text, ListItem } from '@/ui';
import { formatBRL } from '../money';
import type { Transaction } from '../transaction';

/** One entry; tapping it picks its category. */
export function TransactionRow({ tx, onPress }: { tx: Transaction; onPress(): void }) {
  const when = [formatWhen(tx.occurredAt), tx.account, tx.source === 'routine' ? 'rotina' : null].filter(Boolean).join(' · ');
  return (
    <ListItem
      align="flex-start"
      title={tx.description}
      titleLines={1}
      detail={
        <Stack gap="xs">
          <Text variant="caption" color="muted">
            {when}
          </Text>
          <Tag label={tx.category ?? 'Sem categoria'} tone={tx.category ? 'outline' : 'quiet'} />
        </Stack>
      }
      trailing={
        <Text variant="label" tabular>
          {tx.direction === 'in' ? '+' : '−'}
          {formatBRL(tx.amountCents)}
        </Text>
      }
      onPress={onPress}
      accessibilityHint="Escolher a categoria"
    />
  );
}
