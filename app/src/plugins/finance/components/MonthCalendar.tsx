import { StyleSheet, View } from 'react-native';
import { space, speakerCorners, useTheme } from '@/theme';
import { Text, Touchable } from '@/ui';
import { monthWeeks } from '../calendar';
import { WEEK_INITIALS } from '../money';

export type CalendarDay = {
  day: number;
  /** 0 nothing, 1-4 by quartile of the spending days. */
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
  /** For TalkBack: "Dia 14, R$ 186". */
  label: string;
};

type Props = { days: CalendarDay[]; firstWeekday: number; today?: number | null; onSelect?(day: number): void };

/** The month as a calendar shaded by each day's spending; days to come are outlined. Tapping a day selects it when [onSelect] is given. */
export function MonthCalendar({ days, firstWeekday, today, onSelect }: Props) {
  const t = useTheme();
  const cell = (d: CalendarDay) => (
    <Touchable
      disabled={d.future || !onSelect}
      onPress={() => onSelect?.(d.day)}
      accessibilityLabel={d.label}
      style={[
        styles.cell,
        speakerCorners('edji', space.md, space.xs),
        d.future
          ? { borderColor: t.muted, borderStyle: 'dashed', opacity: 0.4 }
          : { backgroundColor: t.data[d.level], borderColor: today === d.day ? t.text : 'transparent' },
      ]}
    >
      <Text variant="tab" color={d.future ? 'muted' : 'text'} align="center" style={d.future ? null : { color: t.onData[d.level] }}>
        {d.day}
      </Text>
    </Touchable>
  );

  return (
    <View style={styles.weeks}>
      <View style={styles.week}>
        {WEEK_INITIALS.map((w, i) => (
          <View key={i} style={styles.slot}>
            <Text variant="tab" color="muted" align="center">
              {w}
            </Text>
          </View>
        ))}
      </View>
      {monthWeeks(days, firstWeekday).map((week, i) => (
        <View key={i} style={styles.week}>
          {week.map((d, j) => (
            <View key={j} style={styles.slot}>
              {d && cell(d)}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  weeks: { gap: space.xs },
  week: { flexDirection: 'row', gap: space.xs },
  slot: { flex: 1 },
  cell: { aspectRatio: 1, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
