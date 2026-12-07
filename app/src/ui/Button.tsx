import { useEffect, useRef } from 'react';
import { Animated, Pressable, View, type ViewStyle } from 'react-native';
import { radius, space, speakerCorners, TOUCH, useTheme, type ColorRole, type Theme } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/**
 * - `primary`: the one thing to do; at most one per screen.
 * - `secondary`: the way out, or an equal choice.
 * - `text`: a quiet action next to another.
 * - `danger`: deletes; always asks first.
 * - `speech` / `speechQuiet`: the two inside the Edji's speech card.
 */
export type ButtonRole = 'primary' | 'secondary' | 'text' | 'danger' | 'speech' | 'speechQuiet';

type Props = {
  label: string;
  onPress(): void;
  /** Before the label, when a word alone would be less clear. */
  icon?: IconName;
  role?: ButtonRole;
  size?: 'md' | 'sm';
  disabled?: boolean;
  loading?: boolean;
  /** Takes the width of its parent. */
  full?: boolean;
  /** Sits on a card, so a quiet button needs the screen's color. */
  onCard?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

const HEIGHT = { md: TOUCH, sm: 40 } as const;

function look(t: Theme, role: ButtonRole, onCard: boolean, pressed: boolean): { box: ViewStyle; text: ColorRole } {
  switch (role) {
    case 'primary':
      return { box: { backgroundColor: t.accent, opacity: pressed ? 0.8 : 1 }, text: 'onAccent' };
    case 'secondary':
      return { box: { backgroundColor: pressed ? t.pressed : onCard ? t.bg : t.surface }, text: 'text' };
    case 'text':
      return { box: { backgroundColor: pressed ? t.pressed : 'transparent', paddingHorizontal: space.md }, text: 'text' };
    case 'danger':
      return { box: { borderWidth: 2, borderColor: t.danger, backgroundColor: pressed ? t.dangerPressed : 'transparent' }, text: 'danger' };
    case 'speech':
      return { box: { backgroundColor: t.onSpeechStrong, opacity: pressed ? 0.8 : 1 }, text: 'speech' };
    case 'speechQuiet':
      return { box: { borderWidth: 2, borderColor: t.onSpeech, opacity: pressed ? 0.6 : 1 }, text: 'onSpeech' };
  }
}

/** The app's only button. What the person says to the Edji: the straight corner is on the right. */
export function Button({ label, onPress, icon, role = 'primary', size = 'md', disabled, loading, full, onCard = false, accessibilityLabel, accessibilityHint }: Props) {
  const t = useTheme();
  const off = disabled || loading;
  const height = HEIGHT[size];
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      hitSlop={(TOUCH - height) / 2}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        {
          minHeight: height,
          paddingHorizontal: size === 'md' ? space.xl : space.lg,
          paddingVertical: space.xs,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.sm,
        },
        speakerCorners('you', radius.control),
        look(t, role, onCard, pressed).box,
        full && { alignSelf: 'stretch' },
        disabled && !loading && { opacity: 0.4 },
      ]}
    >
      {loading && <LoadingEyes color={t[look(t, role, onCard, false).text] as string} />}
      {icon && !loading && <Icon name={icon} size={18} color={look(t, role, onCard, false).text} />}
      <Text variant="label" color={look(t, role, onCard, false).text}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Two eyes jumping, in place of a spinner. */
export function LoadingEyes({ color }: { color: string }) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: 350, useNativeDriver: true }),
        Animated.timing(value, { toValue: 0, duration: 350, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [value]);
  const eye = (from: number, to: number) => ({
    width: 5,
    height: 16,
    borderRadius: 3,
    backgroundColor: color,
    transform: [{ scaleY: value.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
  });
  return (
    <View style={{ flexDirection: 'row', gap: space.xs }} importantForAccessibility="no-hide-descendants">
      <Animated.View style={eye(1, 0.45)} />
      <Animated.View style={eye(0.45, 1)} />
    </View>
  );
}
