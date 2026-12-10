import { View, type ViewStyle } from 'react-native';
import { useTheme, type ColorRole } from '@/theme';

export type IconName =
  | 'plus' | 'send' | 'stop' | 'right' | 'left' | 'down' | 'up' | 'close' | 'menu' | 'camera' | 'gallery' | 'file' | 'book' | 'check' | 'minus'
  | 'chat' | 'apple' | 'wallet' | 'clock' | 'memory' | 'bars' | 'mic' | 'drag' | 'context' | 'grid' | 'plug'
  | 'car' | 'home' | 'card' | 'calendar' | 'sun' | 'bell' | 'phone' | 'wave' | 'note' | 'income'
  | 'bookmark' | 'bookmarked'
  | 'zap' | 'db' | 'branch' | 'sparkle' | 'play' | 'feed' | 'retry' | 'archive' | 'tag' | 'shield';

type Props = { name: IconName; size?: number; color?: ColorRole; /** A color of its own, for the few icons that carry a category's hue (the graph's nodes). */ tint?: string };

const STROKE = 2.4;

/** Icons drawn with Views on a 24 grid: the app has no SVG (ADR 0014). Decoration: whoever uses one gives the label. */
export function Icon({ name, size = 24, color = 'text', tint }: Props) {
  const t = useTheme();
  const k = size / 24;
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden pointerEvents="none">
      {PARTS[name].map((part, i) => (
        <View key={i} style={draw(part, k, tint ?? t[color])} />
      ))}
    </View>
  );
}

/** A line between two points, a box outline (`open` leaves its top out: a cup), or a filled box; coordinates on the 24 grid. */
type Part =
  | { line: [number, number, number, number] }
  | { box: [number, number, number, number]; r?: number; open?: boolean }
  | { fill: [number, number, number, number]; r?: number };

const BOOKMARK: Part[] = [
  { line: [7, 4.5, 17, 4.5] },
  { line: [7, 4.5, 7, 19.5] },
  { line: [17, 4.5, 17, 19.5] },
  { line: [7, 19.5, 12, 15.5] },
  { line: [17, 19.5, 12, 15.5] },
];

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
  // The bottom bar's icons (ADR 0023), from the Figma's "Ícones novos".
  chat: [{ box: [3.5, 4.5, 17, 14], r: 5 }, { line: [9.5, 10.5, 9.5, 12.5] }, { line: [14.5, 10.5, 14.5, 12.5] }],
  apple: [{ box: [4, 7.5, 16, 12.5], r: 6 }, { line: [12, 7.5, 13.5, 3.5] }],
  wallet: [{ box: [3, 6, 18, 13], r: 3 }, { line: [4, 10.5, 20, 10.5] }, { line: [15, 15, 17, 15] }],
  clock: [{ box: [3.5, 3.5, 17, 17], r: 8.5 }, { line: [12, 8, 12, 12] }, { line: [12, 12, 15, 14] }],
  memory: [{ box: [3, 5, 18, 14], r: 3 }, { line: [12, 5.5, 12, 18.5] }],
  bars: [{ line: [6, 19, 6, 15] }, { line: [10, 19, 10, 12] }, { line: [14, 19, 14, 9] }, { line: [18.5, 19, 18.5, 5.5] }],
  mic: [{ box: [9, 3.5, 6, 11], r: 3 }, { box: [5.5, 9, 13, 8.5], r: 6, open: true }, { line: [12, 17.5, 12, 20.5] }],
  drag: [{ line: [5, 8, 19, 8] }, { line: [5, 12, 19, 12] }, { line: [5, 16, 19, 16] }],
  context: [{ box: [3.5, 3.5, 17, 17], r: 8.5 }, { fill: [9.5, 9.5, 5, 5], r: 2.5 }],
  grid: [{ box: [4, 4, 7, 7], r: 2 }, { box: [13, 4, 7, 7], r: 2 }, { box: [4, 13, 7, 7], r: 2 }, { box: [13, 13, 7, 7], r: 2 }],
  plug: [{ line: [9, 3.5, 9, 7.5] }, { line: [15, 3.5, 15, 7.5] }, { box: [5.5, 8, 13, 8], r: 4 }, { line: [12, 16, 12, 20.5] }],
  // Ready routines (ADR 0029), from the Figma's "Ícones novos · Rotinas".
  car: [{ box: [3, 10, 18, 7], r: 3 }, { line: [6.5, 10, 8.5, 6] }, { line: [8.5, 6, 15.5, 6] }, { line: [15.5, 6, 17.5, 10] }, { fill: [5.5, 15.5, 4, 4], r: 2 }, { fill: [14.5, 15.5, 4, 4], r: 2 }],
  home: [{ line: [3.5, 11, 12, 4] }, { line: [12, 4, 20.5, 11] }, { box: [6, 10.5, 12, 9.5], r: 2 }, { line: [10.5, 20, 10.5, 15] }, { line: [10.5, 15, 13.5, 15] }, { line: [13.5, 15, 13.5, 20] }],
  card: [{ box: [3, 6, 18, 13], r: 3 }, { line: [3.5, 10.5, 20.5, 10.5] }, { line: [6.5, 15, 10, 15] }],
  calendar: [{ box: [4, 5.5, 16, 15], r: 3 }, { line: [4.5, 10.5, 19.5, 10.5] }, { line: [9, 3.5, 9, 7] }, { line: [15, 3.5, 15, 7] }],
  sun: [
    { box: [8, 8, 8, 8], r: 4 },
    { line: [12, 2.5, 12, 4.5] },
    { line: [12, 19.5, 12, 21.5] },
    { line: [2.5, 12, 4.5, 12] },
    { line: [19.5, 12, 21.5, 12] },
    { line: [5.3, 5.3, 6.7, 6.7] },
    { line: [17.3, 17.3, 18.7, 18.7] },
    { line: [18.7, 5.3, 17.3, 6.7] },
    { line: [6.7, 17.3, 5.3, 18.7] },
  ],
  bell: [{ box: [6, 4, 12, 13], r: 6 }, { line: [4, 17, 20, 17] }, { fill: [10, 19, 4, 2.5], r: 1.25 }],
  phone: [{ box: [7, 3, 10, 18], r: 3 }, { line: [11, 17.5, 13, 17.5] }],
  wave: [{ line: [4, 10.5, 4, 13.5] }, { line: [8, 8, 8, 16] }, { line: [12, 4.5, 12, 19.5] }, { line: [16, 8, 16, 16] }, { line: [20, 10.5, 20, 13.5] }],
  note: [{ box: [5, 3, 14, 18], r: 3 }, { line: [9, 8.5, 15, 8.5] }, { line: [9, 12.5, 15, 12.5] }, { line: [9, 16.5, 12, 16.5] }],
  income: [{ box: [5, 5, 14, 14], r: 3 }, { line: [9, 12, 15, 12] }, { line: [12, 9, 12, 15] }],
  // Save a post (Figma 05, seção 5l): a ribbon with a notch; full when it is saved.
  bookmark: BOOKMARK,
  bookmarked: [{ fill: [7, 4.5, 10, 11.5], r: 1 }, ...BOOKMARK],
  // The nodes of a routine's graph (ADR 0044, Figma 5m.0).
  zap: [{ line: [13, 3, 6, 13] }, { line: [6, 13, 12, 13] }, { line: [12, 13, 11, 21] }, { line: [11, 21, 18, 10.5] }, { line: [18, 10.5, 12.5, 10.5] }, { line: [12.5, 10.5, 13, 3] }],
  db: [{ box: [5, 4, 14, 5], r: 2.5 }, { box: [5, 9.5, 14, 5], r: 2.5, open: true }, { box: [5, 15, 14, 5], r: 2.5, open: true }, { line: [5, 6.5, 5, 17.5] }, { line: [19, 6.5, 19, 17.5] }],
  branch: [{ box: [4, 3.5, 4.5, 4.5], r: 2.25 }, { box: [4, 16, 4.5, 4.5], r: 2.25 }, { box: [15.5, 5.5, 4.5, 4.5], r: 2.25 }, { line: [6.25, 8, 6.25, 16] }, { line: [17.75, 10, 17.75, 11.5] }, { line: [17.75, 11.5, 6.5, 14.5] }],
  sparkle: [{ line: [12, 3, 13.5, 10.5] }, { line: [13.5, 10.5, 21, 12] }, { line: [21, 12, 13.5, 13.5] }, { line: [13.5, 13.5, 12, 21] }, { line: [12, 21, 10.5, 13.5] }, { line: [10.5, 13.5, 3, 12] }, { line: [3, 12, 10.5, 10.5] }, { line: [10.5, 10.5, 12, 3] }],
  play: [{ line: [8, 5, 19, 12] }, { line: [19, 12, 8, 19] }, { line: [8, 19, 8, 5] }],
  feed: [{ box: [5, 3, 14, 18], r: 3 }, { line: [9, 8, 15, 8] }, { line: [9, 12, 15, 12] }, { line: [9, 16, 12.5, 16] }],
  retry: [{ box: [5, 5, 14, 14], r: 7 }, { line: [14.5, 2.5, 17.5, 5.5] }, { line: [17.5, 5.5, 14.5, 8.5] }],
  archive: [{ box: [3.5, 4, 17, 5], r: 1.5 }, { box: [5, 9, 14, 11], r: 1.5, open: true }, { line: [10, 13, 14, 13] }],
  tag: [{ line: [4, 4, 12, 4] }, { line: [12, 4, 20, 12] }, { line: [20, 12, 12, 20] }, { line: [12, 20, 4, 12] }, { line: [4, 12, 4, 4] }, { fill: [7, 7, 2.5, 2.5], r: 1.25 }],
  shield: [{ line: [12, 3, 19, 6] }, { line: [19, 6, 19, 12] }, { line: [19, 12, 12, 21] }, { line: [12, 21, 5, 12] }, { line: [5, 12, 5, 6] }, { line: [5, 6, 12, 3] }],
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
  if (!('box' in part)) return { ...base, backgroundColor: color };
  const outline: ViewStyle = { ...base, borderWidth: STROKE * 0.9 * k, borderColor: color };
  return part.open ? { ...outline, borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 } : outline;
}
