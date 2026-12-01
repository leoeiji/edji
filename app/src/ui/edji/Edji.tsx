import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, View } from 'react-native';
import { useTheme } from '@/theme';
import { BODY_CORNER, FACE_SIZE, MOOD_LABEL, MOODS, type Face, type Mood, type Shape } from './moods';

type Props = { mood: Mood; /** Side of the square, in dp. */ size: number };

const KEYS = ['x', 'y', 'w', 'h', 'r', 'rotate'] as const;
const PARTS = ['body', 'left', 'right'] as const;
type Values = Record<(typeof PARTS)[number], Record<(typeof KEYS)[number], Animated.Value>>;

const BLINK_EVERY_MS = 4800;

const valuesOf = (face: Face): Values =>
  Object.fromEntries(
    PARTS.map((p) => [p, Object.fromEntries(KEYS.map((k) => [k, new Animated.Value(face[p][k])]))]),
  ) as Values;

/** The Edji: a speech balloon with two eyes. It morphs between moods and blinks when idle; with reduced motion it only changes. One per screen. */
export function Edji({ mood, size }: Props) {
  const t = useTheme();
  const values = useRef<Values>(null);
  values.current ??= valuesOf(MOODS[mood]);
  const blink = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let live = true;
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (!live) return;
      const moves = PARTS.flatMap((p) => KEYS.map((k) => ({ value: values.current![p][k], to: MOODS[mood][p][k] })));
      if (still) return moves.forEach((m) => m.value.setValue(m.to));
      Animated.parallel(moves.map((m) => Animated.spring(m.value, { toValue: m.to, useNativeDriver: false, speed: 14, bounciness: 9 }))).start();
      if (mood !== 'idle') return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.delay(BLINK_EVERY_MS),
          Animated.timing(blink, { toValue: 0.1, duration: 90, useNativeDriver: false }),
          Animated.timing(blink, { toValue: 1, duration: 90, useNativeDriver: false }),
        ]),
      );
      loop.start();
    });
    return () => {
      live = false;
      loop?.stop();
      blink.setValue(1);
    };
  }, [mood, blink]);

  const k = size / FACE_SIZE;
  const box = (part: keyof Face, extra: object = {}) => {
    const v = values.current![part];
    return {
      position: 'absolute' as const,
      left: Animated.multiply(v.x, k),
      top: Animated.multiply(v.y, k),
      width: Animated.multiply(v.w, k),
      height: Animated.multiply(v.h, k),
      transform: [{ rotate: v.rotate.interpolate({ inputRange: [-180, 180], outputRange: ['-180deg', '180deg'] }) }, ...(part === 'body' ? [] : [{ scaleY: blink }])],
      ...extra,
    };
  };
  const round = Animated.multiply(values.current.body.r, k);

  return (
    <View style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel={`Edji ${MOOD_LABEL[mood]}`}>
      <Animated.View
        style={box('body', {
          backgroundColor: t.accent,
          borderTopLeftRadius: round,
          borderTopRightRadius: round,
          borderBottomRightRadius: round,
          borderBottomLeftRadius: BODY_CORNER * k,
        })}
      />
      {(['left', 'right'] as const).map((p) => (
        <Animated.View key={p} style={box(p, { backgroundColor: t.onAccent, borderRadius: Animated.multiply(values.current![p].r, k) })} />
      ))}
    </View>
  );
}

/** A still shape of the drawing, scaled by [k]. */
export function shapeStyle(s: Shape, k = 1) {
  return {
    position: 'absolute' as const,
    left: s.x * k,
    top: s.y * k,
    width: s.w * k,
    height: s.h * k,
    borderRadius: s.r * k,
    transform: [{ rotate: `${s.rotate}deg` }],
  };
}
