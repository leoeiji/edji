import { View, type ViewStyle } from 'react-native';
import { useTheme, type ColorRole } from '@/theme';

export type IconName =
  | 'plus' | 'send' | 'stop' | 'right' | 'left' | 'down' | 'up' | 'close' | 'menu' | 'camera' | 'gallery' | 'file' | 'book' | 'check' | 'minus';

type Props = { name: IconName; size?: number; color?: ColorRole };

const STROKE = 2.4;

/** Icons drawn with Views on a 24 grid: the app has no SVG (ADR 0014). Decoration: whoever uses one gives the label. */
export function Icon({ name, size = 24, color = 'text' }: Props) {
  const t = useTheme();
  const k = size / 24;
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden pointerEvents="none">
      {PARTS[name].map((part, i) => (
        <View key={i} style={draw(part, k, t[color])} />
      ))}
    </View>
  );
}

/** A line between two points, a box outline, or a filled box; coordinates on the 24 grid. */
type Part =
  | { line: [number, number, number, number] }
  | { box: [number, number, number, number]; r?: number }
  | { fill: [number, number, number, number]; r?: number };

const PARTS: Record<IconName, Part[]> = {
  plus: [{ line: [5, 12, 19, 12] }, { line: [12, 5, 12, 19] }],
  send: [{ line: [12, 5.5, 12, 19] }, { line: [12, 5, 6, 11] }, { line: [12, 5, 18, 11] }],
  stop: [{ fill: [6.5, 6.5, 11, 11], r: 2.5 }],
  right: [{ line: [9, 6, 15, 12] }, { line: [15, 12, 9, 18] }],
  left: [{ line: [15, 6, 9, 12] }, { line: [9, 12, 15, 18] }],
  down: [{ line: [6, 9, 12, 15] }, { line: [12, 15, 18, 9] }],
  up: [{ line: [6, 15, 12, 9] }, { line: [12, 9, 18, 15] }],
  close: [{ line: [6, 6, 18, 18] }, { line: [18, 6, 6, 18] }],
  menu: [{ line: [4, 9, 20, 9] }, { line: [4, 15, 14, 15] }],
  camera: [{ box: [3, 7, 18, 13], r: 3 }, { box: [8.5, 10, 7, 7], r: 3.5 }, { fill: [9, 4, 6, 4], r: 1 }],
  gallery: [{ box: [3, 4, 18, 16], r: 3 }, { line: [5, 17, 10, 12] }, { line: [10, 12, 14, 16] }, { line: [14, 16, 16, 14] }, { line: [16, 14, 19, 17] }],
  file: [{ box: [5, 3, 14, 18], r: 3 }, { line: [9, 9, 15, 9] }, { line: [9, 14, 13, 14] }],
  book: [{ box: [3, 5, 10, 14], r: 2 }, { box: [11, 5, 10, 14], r: 2 }],
  check: [{ line: [5, 12.5, 10, 17.5] }, { line: [10, 17.5, 19, 7] }],
  minus: [{ line: [5, 12, 19, 12] }],
};

function draw(part: Part, k: number, color: string): ViewStyle {
  if ('line' in part) {
    const [x1, y1, x2, y2] = part.line;
    const length = Math.hypot(x2 - x1, y2 - y1) + STROKE;
    return {
      position: 'absolute',
      left: ((x1 + x2) / 2 - length / 2) * k,
      top: ((y1 + y2) / 2 - STROKE / 2) * k,
      width: length * k,
      height: STROKE * k,
      borderRadius: (STROKE / 2) * k,
      backgroundColor: color,
      transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }],
    };
  }
  const [x, y, w, h] = 'box' in part ? part.box : part.fill;
  const base: ViewStyle = { position: 'absolute', left: x * k, top: y * k, width: w * k, height: h * k, borderRadius: (part.r ?? 0) * k };
  return 'box' in part ? { ...base, borderWidth: STROKE * 0.9 * k, borderColor: color } : { ...base, backgroundColor: color };
}
