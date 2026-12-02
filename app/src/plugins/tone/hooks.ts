import { getConversation } from '@/core/chatStore';
import type { PluginHooks } from '@/core/plugin';
import { toneAt } from './store';
import { toneText } from './tone';

/**
 * Adds the person's tone to chat and voice turns (ADR 0017), never to
 * routines, titles or the memory's extraction, which stay plain. A saved
 * conversation reads the tone as it was when it began, so its instructions
 * never change mid-way; a change made during it reaches the model through
 * the `tone.set` reply in the history. An unsaved voice session reads it now.
 */
export function toneHooks(now: () => number = Date.now): PluginHooks {
  return {
    async 'turn.start'(event, ctx) {
      const { source, conversationId } = event.origin;
      if (source !== 'chat' && source !== 'voice') return;
      const conversation = typeof conversationId === 'number' ? await getConversation(ctx.db, conversationId) : null;
      const text = toneText(await toneAt(ctx.db, conversation?.createdAt ?? now()), source);
      return text ? { addInstructions: text } : undefined;
    },
  };
}
