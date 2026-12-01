import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { radius, space, speakerCorners, useTheme, type Space } from '@/theme';
import { Eyes } from './edji/Eyes';
import type { Mood } from './edji/moods';
import { Row } from './layout';
import { Touchable } from './Touchable';

type CardProps = ViewProps & { gap?: Space; /** Makes the whole card tappable. */ onPress?: () => void; accessibilityState?: { expanded?: boolean } };

/** A group of things the Edji shows: the straight corner is on the left. */
export function Card({ gap = 'md', onPress, style, ...rest }: CardProps) {
  const t = useTheme();
  const box = [{ backgroundColor: t.surface, padding: space.lg, gap: space[gap] }, speakerCorners('edji', radius.card), style];
  return onPress ? <Touchable {...rest} onPress={onPress} style={box} /> : <View {...rest} style={box} />;
}

type SpeechProps = { mood?: Mood; children: ReactNode; /** Left of the eyes, like a month to walk through. */ top?: ReactNode };

/** The Edji speaking with its body: what matters on this screen, with its eyes in the corner. One per screen. */
export function Speech({ mood = 'idle', children, top }: SpeechProps) {
  const t = useTheme();
  return (
    <View style={[{ backgroundColor: t.speech, paddingHorizontal: space.xl, paddingVertical: space.lg, gap: space.md }, speakerCorners('edji', radius.card)]}>
      <Row justify={top ? 'space-between' : 'flex-end'}>
        {top}
        <Eyes mood={mood} color={t.onSpeechStrong} />
      </Row>
      {children}
    </View>
  );
}
