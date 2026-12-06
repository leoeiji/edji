import { View } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Bars, Picture, Stack, Text } from '@/ui';
import { toneColor } from '../format';
import type { Thumb as ThumbData } from '../types';

export const THUMB_SIZE = 76;

/** The square at the right of a row: the article's picture, a big number, or bars with the number below. */
export function Thumb({ thumb }: { thumb: ThumbData }) {
  const t = useTheme();
  if (thumb.kind === 'image') return <Picture uri={thumb.url} width={THUMB_SIZE} height={THUMB_SIZE} />;
  const box = [
    { width: THUMB_SIZE, height: THUMB_SIZE, backgroundColor: t.surface, padding: space.sm, justifyContent: 'flex-end' as const },
    speakerCorners('edji', radius.corner * 3),
  ];
  if (thumb.kind === 'number') {
    return (
      <View style={[box, { justifyContent: 'center', alignItems: 'center' }]}>
        <Stack gap="xs" style={{ alignItems: 'center' }}>
          <Text variant="title" color={toneColor(thumb.tone)} numberOfLines={1} adjustsFontSizeToFit tabular>
            {thumb.value}
          </Text>
          {thumb.label && (
            <Text variant="tab" color="muted" numberOfLines={1}>
              {thumb.label}
            </Text>
          )}
        </Stack>
      </View>
    );
  }
  return (
    <View style={box}>
      <Stack gap="xs">
        <Bars values={thumb.values} height={30} highlightFrom={thumb.highlightFrom} color={thumb.tone === 'bad' ? 'danger' : 'accent'} gap={2} />
        <Text variant="label" color={toneColor(thumb.tone)} numberOfLines={1} adjustsFontSizeToFit tabular>
          {thumb.value}
        </Text>
      </Stack>
    </View>
  );
}
