import { StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '@/theme';
import { IconButton, Row, Speech, Stack, Text, Touchable } from '@/ui';
import type { MonthDashboard } from '../insights';
import { formatBRL, formatBRLRounded, monthOnly } from '../money';

type Props = {
  dashboard: MonthDashboard;
  month: number;
  selected: number | null;
  canGoNext: boolean;
  onPrevious(): void;
  onNext(): void;
  onSelectDay(day: number): void;
};

const CHART_HEIGHT = 84;
const BAR_MAX = 72;

/** Keeps "R$" on the line of its value. */
const keepMoney = (s: string) => s.replace(/R\$ /g, 'R$ ');

/**
 * The month at a glance, in the Edji's body: what went out so far, where it
 * ends at this pace and one bar per day. Recurring charges are a ring, out of
 * the scale; a day with nothing out is a dot, a day to come a dash. Tapping a
 * bar opens the day.
 */
export function MonthPulse({ dashboard: d, month, selected, canGoNext, onPrevious, onNext, onSelectDay }: Props) {
  const t = useTheme();
  const name = monthOnly(month);
  const label = d.isCurrent ? `${name.charAt(0).toUpperCase()}${name.slice(1)} · dia ${d.daysPassed} de ${d.totalDays}` : `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const sub = d.spentCents === 0
    ? `Nada saiu em ${name}${d.isCurrent ? ' até agora' : ''}.`
    : d.projectionCents !== null
      ? `Gastos até hoje. No ritmo de agora, ${name} fecha perto de ${formatBRLRounded(roundForProjection(d.projectionCents))}.`
      : d.isCurrent
        ? 'Gastos até hoje.'
        : `Gastos em ${name}.`;
  const ticks = [1, 8, 15, 22, d.totalDays].filter((n, i, all) => n <= d.totalDays && all.indexOf(n) === i);

  return (
    <Speech
      top={
        <Row gap="xs">
          <IconButton role="speech" size={32} icon="left" label="Mês anterior" onPress={onPrevious} />
          <Text variant="label" color="onSpeechStrong">
            {label}
          </Text>
          <IconButton role="speech" size={32} icon="right" label="Próximo mês" onPress={onNext} disabled={!canGoNext} />
        </Row>
      }
    >
      <Stack gap="xs">
        <Text variant="display" color="onSpeech" tabular>
          {keepMoney(formatBRLRounded(d.spentCents))}
        </Text>
        <Text variant="caption" color="onSpeech">
          {keepMoney(sub)}
        </Text>
      </Stack>

      <View style={styles.chart} accessibilityLabel="Gasto por dia do mês">
        {d.days.map((day) => {
          const on = selected === day.day;
          const dim = selected !== null && !on;
          return (
            <Touchable
              key={day.day}
              disabled={day.future}
              onPress={() => onSelectDay(day.day)}
              hitSlop={{ top: 8, bottom: 8 }}
              accessibilityLabel={`Dia ${day.day}${day.future ? ', ainda não chegou' : day.empty ? ', nada saiu' : `, ${formatBRL(day.cents)}`}${day.hasFixed ? ', com conta fixa' : ''}`}
              accessibilityState={{ selected: on, disabled: day.future }}
              style={styles.column}
            >
              {day.hasFixed && <View style={[styles.ring, { borderColor: t.onSpeechStrong }]} />}
              {day.future ? (
                <View style={[styles.dash, { backgroundColor: t.onSpeechStrong }]} />
              ) : day.cents > 0 ? (
                <View style={[styles.bar, { height: Math.max(4, day.height * BAR_MAX), backgroundColor: t.onSpeechStrong, opacity: dim ? 0.35 : 1 }]} />
              ) : (
                <View style={[styles.dot, { backgroundColor: t.onSpeechStrong }]} />
              )}
            </Touchable>
          );
        })}
      </View>
      <View style={styles.axis}>
        {ticks.map((n) => {
          const today = d.isCurrent && n === d.daysPassed;
          return (
            <Text
              key={n}
              variant="tab"
              color="onSpeechStrong"
              style={[styles.tick, { left: `${((n - 0.5) / d.totalDays) * 100}%`, opacity: today ? 1 : 0.7 }]}
            >
              {today ? 'hoje' : n}
            </Text>
          );
        })}
      </View>
      <Row gap="lg" wrap>
        <Row gap="xs">
          <View style={[styles.dot, { backgroundColor: t.onSpeechStrong }]} />
          <Text variant="tab" color="onSpeechStrong">
            {d.freeDays === 1 ? '1 dia sem gasto' : `${d.freeDays} dias sem gasto`}
          </Text>
        </Row>
        {d.fixed.length > 0 && (
          <Row gap="xs">
            <View style={[styles.ring, { borderColor: t.onSpeechStrong }]} />
            <Text variant="tab" color="onSpeechStrong">
              conta fixa, fora da escala
            </Text>
          </Row>
        )}
      </Row>

      <View style={[styles.rule, { backgroundColor: t.onSpeechStrong }]} />
      <Row gap="md" align="flex-start">
        {[
          ['Dia a dia', formatBRLRounded(d.dailyCents)],
          ['Por dia', formatBRLRounded(d.perDayCents)],
          ['Fixos', formatBRLRounded(d.fixedCents)],
        ].map(([k, v]) => (
          <Stack key={k} gap="xs" grow>
            <Text variant="tab" color="onSpeechStrong">
              {k}
            </Text>
            <Text variant="label" color="onSpeech" tabular numberOfLines={1} adjustsFontSizeToFit>
              {v}
            </Text>
          </Stack>
        ))}
      </Row>
    </Speech>
  );
}

/** A projection is a guess: round it to what can honestly be said (R$ 5.021 → R$ 5.000; R$ 812 → R$ 810). */
export function roundForProjection(cents: number): number {
  const reais = cents / 100;
  const step = reais >= 1000 ? 100 : 10;
  return Math.round(reais / step) * step * 100;
}

const styles = StyleSheet.create({
  chart: { height: CHART_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  column: { flex: 1, maxWidth: 10, alignItems: 'center', justifyContent: 'flex-end', gap: 3, height: CHART_HEIGHT },
  bar: { width: '80%', minWidth: 3, borderTopLeftRadius: radius.corner / 3, borderTopRightRadius: radius.corner / 3 },
  dash: { width: '80%', height: 2, opacity: 0.3 },
  dot: { width: 5, height: 5, borderRadius: radius.corner, opacity: 0.6 },
  ring: { width: 7, height: 7, borderRadius: radius.corner, borderWidth: 1.5 },
  axis: { height: 16, marginTop: -space.xs },
  tick: { position: 'absolute', width: 32, marginLeft: -16, textAlign: 'center' },
  rule: { height: 1, opacity: 0.2 },
});
