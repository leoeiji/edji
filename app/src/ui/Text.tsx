import { Text as RNText, type TextProps } from 'react-native';
import { typography, useTheme, type ColorRole, type TextVariant } from '@/theme';

type Props = TextProps & {
  variant?: TextVariant;
  color?: ColorRole;
  align?: 'left' | 'center' | 'right';
  /** Digits of equal width, for columns of numbers. */
  tabular?: boolean;
  /** Takes the free space of a row. */
  grow?: boolean;
};

/** The app's only text: a style from the type scale and a color role. Inside another Text, pass only what changes. */
export function Text({ variant = 'body', color = 'text', align, tabular, grow, style, ...rest }: Props) {
  const t = useTheme();
  return (
    <RNText
      {...rest}
      style={[
        typography[variant],
        { color: t[color], includeFontPadding: false },
        align && { textAlign: align },
        tabular && { fontVariant: ['tabular-nums'] },
        grow && { flex: 1 },
        style,
      ]}
    />
  );
}
