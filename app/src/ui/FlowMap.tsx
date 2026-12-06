import { View } from 'react-native';
import { space, speakerCorners, useTheme } from '@/theme';
import { Row, Stack } from './layout';
import { Text } from './Text';

/** One stop of the map, with how many times it worked (null hides the count). */
export type FlowStop = { key: string; label: string; count: number | null };

type Props = {
  /** Rows from top to bottom; a connector joins each row to the next. */
  rows: FlowStop[][];
  /** Stops lit now, filled with the accent. */
  lit: ReadonlySet<string>;
  /** Stops drawn with weight even when off, like a gate. */
  strong?: ReadonlySet<string>;
  /** Rows that sit apart, like a boundary being crossed, with their caption. */
  boundaries?: Record<number, string>;
};

/**
 * A top-to-bottom map of stops, where a path lights up. Knows nothing about
 * what the stops are; told by the labels, the light only adds weight.
 */
export function FlowMap({ rows, lit, strong = new Set(), boundaries = {} }: Props) {
  const t = useTheme();
  return (
    <Stack gap="xs">
      {rows.map((row, i) => (
        <Stack key={row.map((s) => s.key).join('|')} gap="xs">
          {i > 0 && boundaries[i] ? (
            <View style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: t.muted, paddingTop: space.xs }}>
              <Text variant="caption" color="muted" align="center">
                {boundaries[i]}
              </Text>
            </View>
          ) : i > 0 ? (
            <View style={{ alignSelf: 'center', width: 2, height: space.sm, backgroundColor: row.some((s) => lit.has(s.key)) ? t.accent : t.surface }} />
          ) : null}
          <Row gap="sm" style={{ justifyContent: 'center' }}>
            {row.map((s) => {
              const on = lit.has(s.key);
              const heavy = strong.has(s.key);
              const bg = on ? t.accent : heavy ? t.speech : t.bg;
              return (
                <View
                  key={s.key}
                  accessibilityLabel={`${s.label}${on ? ', aceso' : ''}${s.count === null ? '' : `, ${s.count} hoje`}`}
                  style={[
                    { flex: 1, maxWidth: 160, paddingVertical: space.xs, paddingHorizontal: space.sm, backgroundColor: bg, borderWidth: 1.5, borderColor: on ? t.accent : t.text },
                    speakerCorners('edji', 12, 3),
                  ]}
                >
                  <Text variant="caption" color={on ? 'onAccent' : heavy ? 'onSpeech' : 'text'} align="center" numberOfLines={1}>
                    {s.label}
                  </Text>
                  {s.count !== null ? (
                    <Text variant="caption" color={on ? 'onAccent' : heavy ? 'onSpeech' : 'muted'} align="center" tabular>
                      {s.count} hoje
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </Row>
        </Stack>
      ))}
    </Stack>
  );
}
