import { Stack, Text, ValueRow } from '@/ui';
import type { MonthStory } from '../insights';
import { formatBRL, formatBRLRounded } from '../money';

/** Small purchases repeated many times, and charges that come back every month, with what they cost in a year. */
export function SmallThingsCard({ small, recurring }: Pick<MonthStory, 'small' | 'recurring'>) {
  return (
    <>
      {small.map((s) => (
        <Stack key={s.description} gap="xs">
          <ValueRow label={s.description} value={formatBRL(s.totalCents)} />
          <Text variant="caption" color="muted">
            {s.count} vezes, {formatBRL(s.avgCents)} cada. No ritmo do mês, {formatBRLRounded(s.yearlyCents)} por ano.
          </Text>
        </Stack>
      ))}
      {recurring.items.length > 0 && (
        <Stack gap="xs">
          <ValueRow label="Contas que se repetem" value={formatBRL(recurring.monthlyCents)} />
          {recurring.items.map((r) => (
            <ValueRow key={r.description} quiet label={r.description} value={formatBRL(r.cents)} />
          ))}
          <Text variant="caption" color="muted">
            {formatBRLRounded(recurring.monthlyCents * 12)} por ano. Vale revisar o que ainda faz sentido.
          </Text>
        </Stack>
      )}
    </>
  );
}
