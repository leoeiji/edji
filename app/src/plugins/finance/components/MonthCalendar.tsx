import { StyleSheet, View } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Row, Text, Touchable } from '@/ui';
import type { DayCell } from '../insights';
import { formatBRLRounded } from '../money';
import { monthWeeks } from '../calendar';

type Props = { days: DayCell[]; firstWeekday: number; selected: number | null; onSelect(day: number): void };

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const SHADES = [1, 2, 3, 4] as const;

/**
 * The month as a calendar shaded by each day's spending (recurring charges
 * left out of the shade, marked with a dot). Tapping a day selects it.
 */
export function MonthCalendar({ days, firstWeekday, selected, onSelect }: Props) {
  const t = useTheme();
  const day = (d: DayCell) => {
    const on = t.onData[d.level];
    return (
      <Touchable
        disabled={d.future}
        onPress={() => onSelect(d.day)}
        accessibilityState={{ selected: selected === d.day, disabled: d.future }}
        accessibilityLabel={`Dia ${d.day}${d.future ? ', ainda não chegou' : `, ${formatBRLRounded(d.cents)}`}`}
        style={[
          styles.cell,
          speakerCorners('edji', space.md, space.xs),
          { backgroundColor: d.future ? 'transparent' : t.data[d.level], borderColor: selected === d.day ? t.text : 'transparent' },
        ]}
      >
        <Text variant="caption" color={d.future ? 'muted' : 'text'} style={d.future ? null : { color: on }}>
          {d.day}
        </Text>
        {d.hasRecurring ? <View style={[styles.dot, { backgroundColor: on }]} /> : null}
      </Touchable>
    );
  };

  return (
    <View style={styles.weeks}>
      <View style={styles.week}>
        {WEEK.map((w, i) => (
          <View key={i} style={styles.slot}>
            <Text variant="caption" color="muted" align="center">
              {w}
            </Text>
          </View>
        ))}
      </View>
      {monthWeeks(days, firstWeekday).map((week, i) => (
        <View key={i} style={styles.week}>
          {week.map((d, j) => (
            <View key={j} style={styles.slot}>
              {d && day(d)}
            </View>
          ))}
        </View>
      ))}
      <Row gap="xs" wrap style={styles.scale}>
        <Text variant="caption" color="muted">
          Menos
        </Text>
        {SHADES.map((l) => (
          <View key={l} style={[styles.swatch, { backgroundColor: t.data[l] }]} />
        ))}
        <Text variant="caption" color="muted">
          Mais · ponto: conta que se repete
        </Text>
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  weeks: { gap: space.xs },
  week: { flexDirection: 'row', gap: space.xs },
  slot: { flex: 1 },
  cell: { aspectRatio: 1, padding: space.xs, borderWidth: 2, justifyContent: 'space-between' },
  dot: { width: 5, height: 5, borderRadius: radius.corner, alignSelf: 'flex-end' },
  scale: { marginTop: space.xs },
  swatch: { width: 14, height: 14, borderRadius: radius.corner },
});
