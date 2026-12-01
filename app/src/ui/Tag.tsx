import { Pressable, View } from 'react-native';
import { space, speakerCorners, useTheme, type ColorRole, type Speaker, type Theme } from '@/theme';
import { Text } from './Text';

export type TagTone = 'quiet' | 'strong' | 'outline' | 'danger';

function look(t: Theme, tone: TagTone): { bg: string; line: string; text: ColorRole } {
  if (tone === 'strong') return { bg: t.accent, line: t.accent, text: 'onAccent' };
  if (tone === 'outline') return { bg: 'transparent', line: t.text, text: 'text' };
  if (tone === 'danger') return { bg: 'transparent', line: t.danger, text: 'danger' };
  return { bg: t.bg, line: t.bg, text: 'muted' };
}

const shape = (t: Theme, tone: TagTone, speaker: Speaker) => {
  const { bg, line } = look(t, tone);
  return [{ paddingHorizontal: 10, paddingVertical: 2, borderWidth: 1.5, backgroundColor: bg, borderColor: line }, speakerCorners(speaker, 13, 3)];
};

/** A short fact about a row: an origin, a state, a category. Told by its text; the tone only adds weight. */
export function Tag({ label, tone = 'quiet', align = 'flex-start' }: { label: string; tone?: TagTone; align?: 'flex-start' | 'center' }) {
  const t = useTheme();
  return (
    <View style={[shape(t, tone, 'edji'), { alignSelf: align }]}>
      <Text variant="caption" color={look(t, tone).text}>
        {label}
      </Text>
    </View>
  );
}

type ChipProps = { label: string; selected: boolean; onPress(): void };

/** A tag that filters or picks. */
export function Chip({ label, selected, onPress }: ChipProps) {
  const t = useTheme();
  const tone: TagTone = selected ? 'strong' : 'outline';
  return (
    <Pressable onPress={onPress} hitSlop={space.sm} accessibilityRole="button" accessibilityState={{ selected }} style={[shape(t, tone, 'you'), { paddingVertical: space.xs + 2, paddingHorizontal: space.md }, speakerCorners('you', 18, 4)]}>
      <Text variant="caption" color={look(t, tone).text}>
        {label}
      </Text>
    </Pressable>
  );
}
