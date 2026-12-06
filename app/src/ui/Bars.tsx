import { View } from 'react-native';
import { useTheme, type ColorRole } from '@/theme';

type Props = {
  /** Heights from 0 to 1, oldest first. */
  values: readonly number[];
  height: number;
  /** Bars from this index on take [color]; the ones before are quiet. Without it, all do. */
  highlightFrom?: number;
  color?: ColorRole;
  /** Space between bars. */
  gap?: number;
};

/** A row of vertical bars, drawn with Views (the app has no SVG): a series at a glance. */
export function Bars({ values, height, highlightFrom, color = 'accent', gap = 3 }: Props) {
  const t = useTheme();
  const quiet = t.data[2];
  return (
    <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap }} accessible={false}>
      {values.map((v, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: Math.max(2, Math.round(Math.max(0, Math.min(1, v)) * height)),
            backgroundColor: highlightFrom === undefined || i >= highlightFrom ? t[color] : quiet,
            borderTopLeftRadius: 2,
            borderTopRightRadius: 2,
          }}
        />
      ))}
    </View>
  );
}
