import { View } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Stack, Text } from '@/ui';
import { toneColor } from '../format';
import type { Fact } from '../types';

/** Up to three numbers side by side, divided by thin lines: the top of an open post, or a `numbers` block. */
export function FactsStrip({ facts }: { facts: Fact[] }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: t.surface, paddingVertical: space.md }, speakerCorners('edji', radius.corner * 3)]}>
      {facts.map((f, i) => (
        <Stack key={i} gap="xs" grow style={[{ paddingHorizontal: space.md }, i > 0 && { borderLeftWidth: 1, borderLeftColor: t.bg }]}>
          <Text variant="tab" color="muted" numberOfLines={1}>
            {f.label.toUpperCase()}
          </Text>
          <Text variant="speech" color={toneColor(f.tone)} numberOfLines={1} adjustsFontSizeToFit tabular>
            {f.value}
          </Text>
        </Stack>
      ))}
    </View>
  );
}
