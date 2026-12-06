import { View } from 'react-native';
import { useTheme } from '@/theme';

type Props = {
  /** 0 to 1, clockwise from the top. */
  share: number;
  size: number;
  thickness?: number;
  color: string;
  /** The empty part of the track; the card color by default. */
  track?: string;
};

/**
 * A progress ring drawn with views (the app has no SVG): two half clips,
 * each holding half a ring that turns into view. Knows nothing of what it
 * measures; screens give the label.
 */
export function Ring({ share, size, thickness = 3, color, track }: Props) {
  const t = useTheme();
  const p = Math.max(0, Math.min(1, share));
  const half = size / 2;
  const ring = { position: 'absolute' as const, top: 0, width: size, height: size, borderRadius: half, borderWidth: thickness, borderColor: color };
  // The right clip shows the first 180°, the left one the rest.
  const turn = (side: 'right' | 'left', deg: number) => (
    <View style={{ position: 'absolute', top: 0, left: side === 'right' ? half : 0, width: half, height: size, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', top: 0, left: side === 'right' ? -half : 0, width: size, height: size, transform: [{ rotate: `${deg}deg` }] }}>
        <View style={{ position: 'absolute', top: 0, left: side === 'right' ? 0 : half, width: half, height: size, overflow: 'hidden' }}>
          <View style={{ ...ring, left: side === 'right' ? 0 : -half }} />
        </View>
      </View>
    </View>
  );
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants">
      <View style={{ ...ring, left: 0, borderColor: track ?? t.surface }} />
      {p > 0 && turn('right', Math.min(p, 0.5) * 360)}
      {p > 0.5 && turn('left', (p - 0.5) * 360)}
    </View>
  );
}
