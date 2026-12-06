import { View, type ViewProps } from 'react-native';
import { space, type Space } from '@/theme';

type Props = ViewProps & { gap?: Space; grow?: boolean };

type RowProps = Props & { align?: 'center' | 'flex-start' | 'flex-end' | 'baseline' | 'stretch'; justify?: 'flex-start' | 'flex-end' | 'space-between' | 'center'; wrap?: boolean };

/** Children side by side. */
export function Row({ gap = 'sm', grow, align = 'center', justify, wrap, style, ...rest }: RowProps) {
  return (
    <View
      {...rest}
      style={[{ flexDirection: 'row', gap: space[gap], alignItems: align, justifyContent: justify, flexWrap: wrap ? 'wrap' : undefined }, grow && { flex: 1 }, style]}
    />
  );
}

/** Children one below the other. */
export function Stack({ gap = 'sm', grow, style, ...rest }: Props) {
  return <View {...rest} style={[{ gap: space[gap] }, grow && { flex: 1 }, style]} />;
}

/** Buttons at the end of a card, a sheet or a form: on the person's side. */
export function Actions({ style, ...rest }: ViewProps) {
  return <Row {...rest} justify="flex-end" wrap style={style} />;
}
