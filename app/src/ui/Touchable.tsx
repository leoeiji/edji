import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

type Props = Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> };

/** Anything tappable that isn't a Button: a row, a card, an image. Dims while pressed. */
export function Touchable({ style, accessibilityRole = 'button', disabled, ...rest }: Props) {
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}
    />
  );
}
