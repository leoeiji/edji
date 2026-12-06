import { useEffect } from 'react';
import { ASK_EDJI, onChanged, takeAsk } from '@/core/events';

export type Outgoing = { id: number; text: string };

/**
 * Each request a screen sent with `askEdji` (ADR 0028: "Adicionar" on a
 * ready routine) opens a new conversation and goes to [send], for the chat to
 * send it on its own.
 */
export function useAsk(openConversation: (id: null) => void, send: (outgoing: Outgoing) => void): void {
  useEffect(
    () =>
      onChanged(ASK_EDJI, () => {
        const text = takeAsk();
        if (!text) return;
        openConversation(null);
        send({ id: Date.now(), text });
      }),
    [openConversation, send],
  );
}
