import { Pressable, View } from 'react-native';
import { space, speakerCorners, TOUCH, useTheme } from '@/theme';

type Props = { value: boolean; onChange(value: boolean): void; label: string; disabled?: boolean; /** On the Edji's speech card. */ onSpeech?: boolean };

/** A switch: an Edji that wakes up (eyes open, looking right) and falls asleep (eyes shut). */
export function Toggle({ value, onChange, label, disabled, onSpeech }: Props) {
  const t = useTheme();
  const on = onSpeech ? { bg: t.onSpeechStrong, eyes: t.speech } : { bg: t.accent, eyes: t.onAccent };
  const off = onSpeech ? { bg: 'transparent', eyes: t.onSpeech, line: t.onSpeech } : { bg: t.bg, eyes: t.muted, line: t.muted };
  const eye = value ? { width: 5, height: 16 } : { width: 11, height: 4 };
  return (
    <Pressable
      onPress={() => onChange(!value)}
      disabled={disabled}
      hitSlop={(TOUCH - 32) / 2}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      style={[
        {
          width: 52,
          height: 32,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: value ? 'flex-end' : 'flex-start',
          gap: space.xs + 2,
          paddingHorizontal: 9,
          borderWidth: 2,
          borderColor: value ? on.bg : off.line,
          backgroundColor: value ? on.bg : off.bg,
          opacity: disabled ? 0.4 : 1,
        },
        speakerCorners('edji', 16, 4),
      ]}
    >
      {[0, 1].map((i) => (
        <View key={i} style={[eye, { borderRadius: 3, backgroundColor: value ? on.eyes : off.eyes }]} />
      ))}
    </Pressable>
  );
}
