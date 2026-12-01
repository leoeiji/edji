import { Pressable } from 'react-native';
import { radius, speakerCorners, TOUCH, useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';

type Props = {
  icon: IconName;
  /** What it does, for TalkBack. */
  label: string;
  onPress(): void;
  /** `bare` has no background: the header and the month arrows. */
  role?: 'primary' | 'secondary' | 'bare' | 'speech';
  disabled?: boolean;
  size?: number;
};

/** A button with only an icon. */
export function IconButton({ icon, label, onPress, role = 'secondary', disabled, size = TOUCH }: Props) {
  const t = useTheme();
  const bg = role === 'primary' ? t.accent : role === 'secondary' ? t.surface : 'transparent';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={Math.max(0, (TOUCH - size) / 2)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        { width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 },
        speakerCorners('you', Math.min(radius.control, size / 2)),
      ]}
    >
      <Icon name={icon} color={role === 'primary' ? 'onAccent' : role === 'speech' ? 'onSpeech' : 'text'} />
    </Pressable>
  );
}
