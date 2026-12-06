import { useCallback, useEffect, useState } from 'react';
import type { SharedContent } from '../../../modules/edji-assistant';
import { ASK_EDJI, onChanged, OPEN_CHAT, takeAsk } from '@/core/events';
import { useShare } from './useShare';

export type Incoming = { id: number; shared: SharedContent };
export type Outgoing = { id: number; text: string };

/**
 * What opens a new conversation from outside the chat: `OPEN_CHAT`, a share
 * from another app (ADR 0025: it fills the composer, never sent on its own)
 * and a request sent with `askEdji` (ADR 0029: "Adicionar" on a ready
 * routine, which the chat sends once). Each `take*` clears its value after the
 * chat used it.
 */
export function useInbox(openConversation: (id: null) => void) {
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null);

  useEffect(() => onChanged(OPEN_CHAT, () => openConversation(null)), [openConversation]);

  useEffect(
    () =>
      onChanged(ASK_EDJI, () => {
        const text = takeAsk();
        if (!text) return;
        openConversation(null);
        setOutgoing({ id: Date.now(), text });
      }),
    [openConversation],
  );

  useShare(
    useCallback(
      (shared: SharedContent) => {
        openConversation(null);
        setIncoming({ id: Date.now(), shared });
      },
      [openConversation],
    ),
  );

  return {
    incoming,
    takeIncoming: useCallback(() => setIncoming(null), []),
    outgoing,
    takeOutgoing: useCallback(() => setOutgoing(null), []),
  };
}
