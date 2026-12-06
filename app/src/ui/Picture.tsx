import { useState } from 'react';
import { Image, View } from 'react-native';
import { radius, speakerCorners, useTheme } from '@/theme';

type Props = {
  /** An `https:` address; anything that fails to load leaves the quiet square. */
  uri: string;
  width?: number | '100%';
  height: number;
  /** Decoration unless a label is given. */
  label?: string;
};

/**
 * A picture from the internet, like an article's (ADR 0030): covers its box
 * with the Edji's corners, and a plain surface while it loads or if it fails.
 */
export function Picture({ uri, width = '100%', height, label }: Props) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const box = [{ width, height, backgroundColor: t.surface, overflow: 'hidden' as const }, speakerCorners('edji', Math.min(radius.card, height / 4))];
  return (
    <View style={box} accessible={!!label} accessibilityLabel={label} accessibilityRole={label ? 'image' : undefined}>
      {!failed && <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" onError={() => setFailed(true)} />}
    </View>
  );
}
