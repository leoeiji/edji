import { useCallback, useEffect, useState } from 'react';
import { askEdji, onChanged, takeTarget, targetTopic } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { IconButton, Row, Screen, Section, Segmented, Stack, Text, TextField } from '@/ui';
import { FeaturedCard } from './components/FeaturedCard';
import { FeedRow } from './components/FeedRow';
import { PostView } from './components/PostView';
import { feedSections } from './format';
import { getPost, type PostFilter } from './store';
import type { Post } from './types';
import { useFeed } from './useFeed';

const FILTERS = [
  { key: 'all', label: 'Todos' },
  { key: 'unread', label: 'Não lidos' },
  { key: 'saved', label: 'Salvos' },
] as const;

/**
 * The Feed (ADR 0030): posts the Edji's agents write, fired by routines or
 * asked in the chat. Same row for every post, the day's main one on top, and
 * a field to ask for a new one.
 */
export function FeedView({ ctx }: { ctx: PluginContext }) {
  const [filter, setFilter] = useState<PostFilter>('all');
  const [open, setOpen] = useState<Post | null>(null);
  const [request, setRequest] = useState('');
  const { posts, unread, reload } = useFeed(ctx, filter);

  // A notification opens its post: the Shell leaves the id before coming here.
  const openPending = useCallback(async () => {
    const id = Number(takeTarget('feed'));
    if (!id) return;
    const post = await getPost(ctx.db, id);
    if (post) setOpen(post);
  }, [ctx]);
  useEffect(() => {
    openPending();
    return onChanged(targetTopic('feed'), openPending);
  }, [openPending]);

  if (open) return <PostView ctx={ctx} post={open} onBack={() => setOpen(null)} />;

  const send = () => {
    if (!request.trim()) return;
    askEdji(`Escreva um post no Feed: ${request.trim()}`);
    setRequest('');
  };
  const composer = (
    <Row gap="sm">
      <TextField
        grow
        value={request}
        onChangeText={setRequest}
        placeholder="Pedir um post, ou descreva…"
        accessibilityLabel="Pedir um post"
        onSubmitEditing={send}
        returnKeyType="send"
      />
      <IconButton icon="send" label="Pedir" role="primary" onPress={send} disabled={!request.trim()} />
    </Row>
  );

  const { featured, sections } = feedSections(posts ?? [], Date.now());
  const labels = FILTERS.map((f) => (f.key === 'unread' && unread > 0 ? { ...f, label: `Não lidos · ${unread}` } : f));
  return (
    <Screen onRefresh={reload} footer={composer}>
      <Segmented options={labels} value={filter} onChange={setFilter} />
      {posts?.length === 0 && (
        <Text color="muted">
          {filter === 'all'
            ? 'Nada por aqui ainda. As rotinas com “post no Feed” escrevem aqui, e você pode pedir um post abaixo.'
            : filter === 'unread'
              ? 'Tudo lido.'
              : 'Nenhum post salvo.'}
        </Text>
      )}
      {featured && <FeaturedCard post={featured} onOpen={() => setOpen(featured)} />}
      {sections.map((s) => (
        <Section key={s.label} title={s.label.toUpperCase()}>
          <Stack gap="lg">
            {s.posts.map((p) => (
              <FeedRow key={p.id} post={p} onOpen={() => setOpen(p)} />
            ))}
          </Stack>
        </Section>
      ))}
    </Screen>
  );
}
