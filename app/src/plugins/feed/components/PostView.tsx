import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { askEdji } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { BackLink, Screen, Section, Stack, Text, Touchable } from '@/ui';
import { dayLabel, kicker, readingMinutes } from '../format';
import { postText } from '../post';
import { markRead, setFeedback, setSaved } from '../store';
import type { Post } from '../types';
import { FactsStrip } from './FactsStrip';
import { PostBar } from './PostBar';
import { PostBlock } from './PostBlock';

type Props = { ctx: PluginContext; post: Post; onBack(): void };

/** An open post, like an article: kicker, title, lead, the facts strip, the free blocks and the sources, with the bar pinned below. */
export function PostView({ ctx, post: initial, onBack }: Props) {
  const [post, setPost] = useState(initial);

  useEffect(() => {
    if (initial.readAt !== null) return;
    markRead(ctx.db, initial.id, Date.now()).then(() => ctx.notifyChanged());
  }, [ctx, initial]);

  const change = async (next: Partial<Post>) => {
    setPost((p) => ({ ...p, ...next }));
    if (next.saved !== undefined) await setSaved(ctx.db, post.id, next.saved);
    if (next.feedback !== undefined) await setFeedback(ctx.db, post.id, next.feedback);
    ctx.notifyChanged();
  };

  const text = postText(post);
  const minutes = readingMinutes(text);
  const footer = (
    <PostBar
      text={text}
      post={post}
      onListen={(chunks) => chunks.forEach((c, i) => EdjiAssistant?.speakFallback(`feed-${post.id}-${Date.now()}-${i}`, c, 'preview'))}
      onSave={() => change({ saved: !post.saved })}
      onFeedback={(f) => change({ feedback: post.feedback === f ? 0 : f })}
      onAsk={() => askEdji(`Quero conversar sobre este post do Feed. O que mais vale saber?\n\n${text}`)}
    />
  );

  return (
    <Screen footer={footer}>
      <BackLink label="Feed" onPress={onBack} />
      <Stack gap="sm">
        <Text variant="tab" color="muted">
          {`${dayLabel(post.createdAt, Date.now()).toUpperCase()} · ${kicker(post)}${minutes >= 2 ? ` · ${minutes} MIN DE LEITURA` : ''}`}
        </Text>
        <Text variant="title">{post.title}</Text>
        <Text color="muted">{post.summary}</Text>
      </Stack>
      {post.facts.length > 0 && <FactsStrip facts={post.facts} />}
      {post.blocks.map((b, i) => (
        <PostBlock key={i} block={b} />
      ))}
      {post.sources.length > 0 && (
        <Section title="Fontes">
          {post.sources.map((s, i) => (
            <Touchable key={i} accessibilityRole="link" onPress={() => Linking.openURL(s.url).catch(() => {})}>
              <Text variant="caption" color="muted" numberOfLines={1}>
                {`${i + 1}. ${s.title}`}
              </Text>
            </Touchable>
          ))}
        </Section>
      )}
    </Screen>
  );
}
