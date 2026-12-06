import { weekdayOf } from '@/core/dates';
import { radius, space, useTheme } from '@/theme';
import { Dot, Icon, Row, Stack, Text, Touchable } from '@/ui';
import type { WeekDay } from '../stats';

const LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

type Props = {
  days: WeekDay[];
  selected: string;
  /** No next week from the current one. */
  isCurrent: boolean;
  onPick(day: string): void;
  onShift(by: number): void;
};

/**
 * Seven days in a row, the one shown boxed and a dot under each day with
 * something logged (Figma 5i · A1). It replaces the Semana tab: a day is one
 * touch away, and the arrows walk back a week.
 */
export function WeekStrip({ days, selected, isCurrent, onPick, onShift }: Props) {
  const t = useTheme();
  const arrow = (by: number) => (
    <Touchable
      onPress={() => onShift(by)}
      disabled={by > 0 && isCurrent}
      hitSlop={space.sm}
      accessibilityLabel={by < 0 ? 'Semana anterior' : 'Próxima semana'}
      style={{ opacity: by > 0 && isCurrent ? 0 : 1, paddingVertical: space.md }}
    >
      <Icon name={by < 0 ? 'left' : 'right'} size={16} color="muted" />
    </Touchable>
  );
  return (
    <Row gap="xs">
      {arrow(-1)}
      {days.map((d) => {
        const on = d.day === selected;
        const wd = weekdayOf(d.day);
        return (
          <Touchable
            key={d.day}
            onPress={() => onPick(d.day)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${NAMES[wd]}, dia ${Number(d.day.slice(8))}${d.logged ? ', com registro' : ''}`}
            style={{
              flex: 1,
              alignItems: 'center',
              paddingVertical: space.xs + 2,
              borderRadius: radius.corner * 1.5,
              backgroundColor: on ? t.surface : undefined,
            }}
          >
            <Stack gap="xs" style={{ alignItems: 'center' }}>
              <Text variant="caption" color="muted">
                {LETTERS[wd]}
              </Text>
              <Text variant={on ? 'label' : 'body'} tabular>
                {Number(d.day.slice(8))}
              </Text>
              <Dot size={4} color={d.logged ? t.accent : 'transparent'} />
            </Stack>
          </Touchable>
        );
      })}
      {arrow(1)}
    </Row>
  );
}
