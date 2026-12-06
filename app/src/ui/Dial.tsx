import { Pressable, View } from 'react-native';
import { useTheme } from '@/theme';
import { Text } from './Text';

/** A point on the dial: [minute] of the day (0–1439) on ring [ring] (0 is the outer one). */
export type DialMark = { key: string; minute: number; ring: number; hollow?: boolean; label: string };

type Props = {
  size: number;
  /** Rings inside the outer one, which holds the [outer] marks. */
  rings: number;
  marks: DialMark[];
  /** Minute of the day the hand points to. */
  now: number;
  /** Minutes drawn as a quiet stretch on the outer ring, e.g. [1320, 480] for 22h–8h. */
  quiet?: [number, number];
  title: string;
  subtitle?: string;
  onMark?(key: string): void;
};

const DOT = 8;
const HAND_DOTS = 10;

/**
 * A 24-hour dial, midnight at the top, drawn with views (the app has no SVG):
 * rings, a dotted quiet stretch, a hand of dots and one mark per event. Knows
 * nothing about what the marks mean; one tone, filled or hollow.
 */
export function Dial({ size, rings, marks, now, quiet, title, subtitle, onMark }: Props) {
  const t = useTheme();
  const c = size / 2;
  const outer = c - DOT * 2;
  const step = (outer * 0.55) / Math.max(rings, 1);
  const radiusOf = (ring: number) => outer - ring * step;
  const at = (minute: number, r: number) => {
    const a = (minute / 1440) * Math.PI * 2 - Math.PI / 2;
    return { left: c + r * Math.cos(a), top: c + r * Math.sin(a) };
  };
  const dot = (minute: number, r: number, d: number) => {
    const p = at(minute, r);
    return { position: 'absolute' as const, left: p.left - d / 2, top: p.top - d / 2, width: d, height: d, borderRadius: d / 2 };
  };
  const quietMinutes: number[] = [];
  if (quiet) for (let m = quiet[0]; m !== quiet[1]; m = (m + 30) % 1440) quietMinutes.push(m);

  return (
    <View style={{ width: size, height: size, alignSelf: 'center' }} accessibilityRole="image" accessibilityLabel={`${title}. ${marks.length} marcas no dia.`}>
      {Array.from({ length: rings + 1 }, (_, i) => {
        const r = radiusOf(i);
        return (
          <View
            key={`ring${i}`}
            style={{ position: 'absolute', left: c - r, top: c - r, width: r * 2, height: r * 2, borderRadius: r, borderWidth: 1, borderColor: t.surface }}
          />
        );
      })}
      {quietMinutes.map((m) => (
        <View key={`q${m}`} style={[dot(m, outer + DOT, 4), { backgroundColor: t.muted }]} />
      ))}
      {[0, 360, 720, 1080].map((m) => {
        const p = at(m, c - DOT / 2);
        return (
          <View key={`h${m}`} style={{ position: 'absolute', left: p.left - 14, top: p.top - 10, width: 28, alignItems: 'center' }}>
            <Text variant="caption" color="muted">
              {m / 60}h
            </Text>
          </View>
        );
      })}
      {Array.from({ length: HAND_DOTS }, (_, i) => (
        <View key={`hand${i}`} style={[dot(now, (outer * (i + 1)) / HAND_DOTS, 3), { backgroundColor: t.text }]} />
      ))}
      {marks.map((m) => (
        <Pressable
          key={m.key}
          onPress={onMark ? () => onMark(m.key) : undefined}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={m.label}
          style={[dot(m.minute, radiusOf(m.ring), DOT), m.hollow ? { borderWidth: 1.5, borderColor: t.text, backgroundColor: t.bg } : { backgroundColor: t.text }]}
        />
      ))}
      <View style={{ position: 'absolute', left: c - outer / 2, top: c - 24, width: outer, alignItems: 'center' }}>
        <Text variant="title" tabular>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
