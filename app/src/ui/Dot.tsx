import { View } from 'react-native';

/** A small round mark: a step on a trail. [hollow]: still running. */
export function Dot({ color, size = 10, hollow = false }: { color: string; size?: number; hollow?: boolean }) {
  return <View style={[{ width: size, height: size, borderRadius: size / 2 }, hollow ? { borderWidth: 1.5, borderColor: color } : { backgroundColor: color }]} />;
}
