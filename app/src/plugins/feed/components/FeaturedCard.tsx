import { View } from 'react-native';
import { space, speakerCorners, useTheme } from '@/theme';
import { Dot, Picture, Row, Stack, Text, Touchable } from '@/ui';
import { kicker, toneColor } from '../format';
import type { Post } from '../types';

const PICTURE_HEIGHT = 200;

/** The day's main post: the wide picture, with its first number in a pill, then the title. */
export function FeaturedCard({ post, onOpen }: { post: Post; onOpen(): void }) {
  const t = useTheme();
  const fact = post.facts[0];
  return (
    <Touchable onPress={onOpen} accessibilityLabel={`Destaque. ${post.topic}: ${post.title}`}>
      <Stack gap="sm">
        <View>
          {post.thumb?.kind === 'image' && <Picture uri={post.thumb.url} height={PICTURE_HEIGHT} />}
          {fact && (
            <View style={[styles(t.bg).pill, speakerCorners('edji', 14, 4)]}>
              <Text variant="caption" color="muted">
                {fact.label}{' '}
                <Text variant="label" color={toneColor(fact.tone)} tabular>
                  {fact.value}
                </Text>
              </Text>
            </View>
          )}
        </View>
        <Row gap="xs">
          {post.readAt === null && <Dot color={t.accent} size={8} />}
          <Text variant="tab" color="muted">
            {kicker(post)}
          </Text>
        </Row>
        <Text variant="title">{post.title}</Text>
        <Text color="muted" numberOfLines={2}>
          {post.summary}
        </Text>
      </Stack>
    </Touchable>
  );
}

const styles = (bg: string) => ({
  pill: { position: 'absolute' as const, left: space.md, bottom: space.md, backgroundColor: bg, paddingHorizontal: space.md, paddingVertical: space.xs },
});
