import { useCallback, useEffect, useState } from 'react';
import { onChanged } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { countMemories, isLearning, listMemories, searchText, setLearning } from './store';
import type { Memory, MemoryKind } from './types';

/** Listed per tab without a search; the rest is reached by searching. */
const LIST_LIMIT = 300;

type Data = { items: Memory[]; counts: Record<MemoryKind, number>; learning: boolean };

/**
 * The memory screen's data: one tab of memories, newest first, or the
 * full-text matches of a search. The screen searches only on the device:
 * meaning search needs the network, so it stays with the agent.
 */
export function useMemory(ctx: PluginContext) {
  const [tab, setTab] = useState<MemoryKind>('fact');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<Data | null>(null);

  const reload = useCallback(async () => {
    const q = query.trim();
    const [items, counts, learning] = await Promise.all([
      q ? searchText(ctx.db, q, tab, LIST_LIMIT) : listMemories(ctx.db, tab, LIST_LIMIT),
      countMemories(ctx.db),
      isLearning(ctx.db),
    ]);
    setData({ items, counts, learning });
  }, [ctx.db, tab, query]);

  useEffect(() => {
    reload();
    return onChanged('memory', () => {
      reload();
    });
  }, [reload]);

  return {
    tab,
    setTab,
    query,
    setQuery,
    data,
    reload,
    setLearning: async (on: boolean) => {
      await setLearning(ctx.db, on);
      ctx.notifyChanged();
    },
  };
}
