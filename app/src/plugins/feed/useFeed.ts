import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { onChanged } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { countUnread, listPosts, type PostFilter } from './store';
import type { Post } from './types';

/**
 * The posts of one filter and the unread count. Reloads when a post is
 * published (topic `feed`, also from a routine firing) and when the app comes
 * back to the foreground. `posts` is null until the first load.
 */
export function useFeed(ctx: PluginContext, filter: PostFilter) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [unread, setUnread] = useState(0);

  const reload = useCallback(async () => {
    const [list, count] = await Promise.all([listPosts(ctx.db, filter), countUnread(ctx.db)]);
    setPosts(list);
    setUnread(count);
  }, [ctx, filter]);

  useEffect(() => {
    reload();
    const off = onChanged('feed', reload);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => {
      off();
      sub.remove();
    };
  }, [reload]);

  return { posts, unread, reload };
}
