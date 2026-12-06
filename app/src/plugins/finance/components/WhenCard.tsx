import { StyleSheet, View } from 'react-native';
import { radius, useTheme } from '@/theme';
import { Row, Stack, Text } from '@/ui';
import type { Daypart } from '../insights';
import { formatBRLRounded, WEEK_INITIALS } from '../money';

type Props = { weekdays: number[]; dayparts: Daypart[]; untimed: number };

const WEEK_BAR = 96;
const TRACK = 10;

/** Number on top of a weekday bar: "1.006", without "R$" to fit seven columns. */
const short = (cents: number) => formatBRLRounded(cents).replace('R$ ', '');

/**
 * When the day-to-day money goes out: the sum per weekday (Sunday first) and
 * per part of the day. The biggest of each is full, the rest lighter.
 */
export function WhenCard({ weekdays, dayparts, untimed }: Props) {
  const t = useTheme();
  const maxDay = Math.max(1, ...weekdays);
  const maxPart = Math.max(1, ...dayparts.map((p) => p.cents));
  return (
    <>
      <Row justify="space-between" align="flex-end" accessibilityLabel="Gasto por dia da semana">
        {weekdays.map((cents, i) => (
          <Stack key={i} gap="xs" style={styles.weekday}>
            <Text variant="tab" color={cents === maxDay ? 'text' : 'muted'} align="center" tabular numberOfLines={1} adjustsFontSizeToFit>
              {short(cents)}
            </Text>
            <View
              style={[styles.weekBar, { height: Math.max(4, (cents / maxDay) * WEEK_BAR), backgroundColor: t.accent, opacity: cents === maxDay ? 1 : 0.45 }]}
            />
            <Text variant="tab" align="center">
              {WEEK_INITIALS[i]}
            </Text>
          </Stack>
        ))}
      </Row>
      <View style={[styles.rule, { backgroundColor: t.text }]} />
      {dayparts.map((p) => (
        <Row key={p.key} gap="md" accessibilityLabel={`${p.label}, ${formatBRLRounded(p.cents)}`}>
          <Stack gap="xs" style={styles.part}>
            <Text variant="tab">{p.label}</Text>
            <Text variant="tab" color="muted">
              {p.hours}
            </Text>
          </Stack>
          <View style={[styles.track, { backgroundColor: t.bg }]}>
            {p.cents > 0 && (
              <View style={[styles.fill, { width: `${(p.cents / maxPart) * 100}%`, backgroundColor: t.accent, opacity: p.cents === maxPart ? 1 : 0.45 }]} />
            )}
          </View>
          <Text variant="tab" tabular align="right" style={styles.value}>
            {formatBRLRounded(p.cents)}
          </Text>
        </Row>
      ))}
      <Text variant="caption" color="muted">
        Pela hora de cada registro. Fixos ficam de fora
        {untimed > 0 ? `, e ${untimed === 1 ? '1 registro sem hora' : `${untimed} registros sem hora`} também` : ''}.
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  weekday: { width: 40, alignItems: 'center' },
  weekBar: { width: 28, borderRadius: radius.corner / 1.5 },
  rule: { height: 1, opacity: 0.12 },
  part: { width: 84, gap: 0 },
  track: { flex: 1, height: TRACK, borderRadius: TRACK / 2, overflow: 'hidden' },
  fill: { height: TRACK, borderRadius: TRACK / 2 },
  value: { width: 64 },
});
