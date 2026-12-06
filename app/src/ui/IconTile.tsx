import { StyleSheet, View } from 'react-native';
import { radius, useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';

type Props = { name: IconName; size?: number };

/** An icon in a small quiet square: what a row is about (ready routines, ADR 0028). Decoration: the row gives the label. */
export function IconTile({ name, size = 36 }: Props) {
  const t = useTheme();
  return (
    <View style={[styles.box, { width: size, height: size, backgroundColor: t.surface }]} importantForAccessibility="no-hide-descendants">
      <Icon name={name} size={Math.round(size * 0.55)} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.corner * 1.5 } });
