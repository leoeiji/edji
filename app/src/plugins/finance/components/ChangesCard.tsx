import { DivergingBar, Row, Stack, Text, ValueRow } from '@/ui';
import type { CategoryChange } from '../insights';
import { formatBRLRounded } from '../money';

/** Per category, a bar to the right when it rose and to the left when it fell, against the same days of last month. */
export function ChangesCard({ rows }: { rows: CategoryChange[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.diffCents)));
  return (
    <>
      <Row justify="space-between">
        <Text variant="caption" color="muted">
          ← gastou menos
        </Text>
        <Text variant="caption" color="muted">
          gastou mais →
        </Text>
      </Row>
      {rows.map((r) => (
        <Stack key={r.name} gap="xs">
          <ValueRow label={r.name} value={`${r.diffCents > 0 ? '+' : r.diffCents < 0 ? '−' : ''}${formatBRLRounded(Math.abs(r.diffCents))}`} />
          <DivergingBar up={r.diffCents >= 0} size={Math.abs(r.diffCents) / max} />
        </Stack>
      ))}
    </>
  );
}
