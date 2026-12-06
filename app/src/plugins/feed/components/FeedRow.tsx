import { useTheme } from '@/theme';
import { Dot, Row, Stack, Text, Touchable } from '@/ui';
import { isAlert, kicker } from '../format';
import type { Post } from '../types';
import { Thumb } from './Thumb';

/** A post in the list, all the same way: kicker with the unread dot, title, two lines and the thumbnail. */
export function FeedRow({ post, onOpen }: { post: Post; onOpen(): void }) {
  const t = useTheme();
  const unread = post.readAt === null;
  return (
    <Touchable onPress={onOpen} accessibilityLabel={`${post.topic}: ${post.title}${unread ? ', não lido' : ''}`}>
      <Row gap="md" align="flex-start">
        <Stack gap="xs" grow>
          <Row gap="xs">
            {unread && <Dot color={isAlert(post) ? t.danger : t.accent} size={8} />}
            <Text variant="tab" color="muted" numberOfLines={1}>
              {kicker(post)}
            </Text>
          </Row>
          <Text variant="label" numberOfLines={3}>
            {post.title}
          </Text>
          <Text variant="caption" color="muted" numberOfLines={2}>
            {post.summary}
          </Text>
        </Stack>
        {post.thumb && <Thumb thumb={post.thumb} />}
      </Row>
    </Touchable>
  );
}
