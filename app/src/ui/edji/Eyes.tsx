import { View } from 'react-native';
import { shapeStyle } from './Edji';
import { EYES, type Mood } from './moods';

/** The Edji's eyes alone. Decoration: the text beside them says the state. */
export function Eyes({ mood, color }: { mood: Mood; color: string }) {
  const { left, right } = EYES[mood];
  return (
    <View style={{ width: 42, height: 32 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[shapeStyle(left), { backgroundColor: color }]} />
      <View style={[shapeStyle(right), { backgroundColor: color }]} />
    </View>
  );
}
