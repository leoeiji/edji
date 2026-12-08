import { useMemo } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { Text } from '../Text';
import { ChunkView } from './Blocks';
import { parseMarkdown, plainSpeech } from './parse';

type Props = { text: string; /** `speech` only holds for one plain paragraph; anything with markup reads as body. */ variant?: 'body' | 'speech' };

/**
 * The Edji's reply as markdown (ADR 0040): links, bold, italic, code, lists,
 * headings, quotes, code blocks and tables, in the app's type and colors.
 * Reads whatever has arrived of a streaming reply.
 */
export function Markdown({ text, variant = 'body' }: Props) {
  const chunks = useMemo(() => parseMarkdown(text), [text]);
  const plain = variant === 'speech' ? plainSpeech(chunks) : null;
  if (plain !== null) {
    return (
      <Text selectable variant="speech">
        {plain}
      </Text>
    );
  }
  return (
    <View style={{ gap: space.md }}>
      {chunks.map((c, i) => (
        <ChunkView key={i} chunk={c} />
      ))}
    </View>
  );
}
