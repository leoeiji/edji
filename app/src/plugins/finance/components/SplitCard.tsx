import { useTheme } from '@/theme';
import { Legend, SplitBar, Stack, Text, ValueRow } from '@/ui';
import type { SplitRow } from '../insights';
import { formatBRLRounded } from '../money';

/** Each category that rose, its increase split into buying more often and each purchase costing more. */
export function SplitCard({ rows }: { rows: SplitRow[] }) {
  const t = useTheme();
  const max = Math.max(1, ...rows.map((r) => Math.max(0, r.frequencyCents) + Math.max(0, r.priceCents)));
  return (
    <>
      {rows.map((r) => (
        <Stack key={r.name}>
          <ValueRow label={r.name} value={`+${formatBRLRounded(r.diffCents)}`} />
          <SplitBar first={Math.max(0, r.frequencyCents) / max} second={Math.max(0, r.priceCents) / max} />
          <Text variant="caption" color="muted">
            {r.caption}
          </Text>
        </Stack>
      ))}
      <Legend color={t.accent} label="Por comprar mais vezes" />
      <Legend outlined color={t.accent} label="Por cada compra custar mais" />
    </>
  );
}
