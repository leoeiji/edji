import type { TurnStartEvent } from '@/agent/hooks';
import { getConversation } from '@/core/chatStore';
import type { PluginContext, PluginHooks } from '@/core/plugin';
import { DEFAULT_DEPS, type MemoryDeps } from './deps';
import { extractFromTurn } from './extract';
import { MAX_PROFILE_FACTS, profileText } from './profile';
import { factsBefore } from './store';

/**
 * When the profile is cut (ADR 0012): facts noted before the conversation
 * began, so the instructions stay the same for the whole conversation and
 * the provider's prompt cache keeps working. What is learned during it is
 * already in its history. An unsaved voice session never adds facts, so it
 * reads them up to now.
 */
export async function profileCutoff(event: Pick<TurnStartEvent, 'origin'>, ctx: PluginContext, now: number): Promise<number> {
  const id = event.origin.conversationId;
  if (typeof id !== 'number') return now;
  return (await getConversation(ctx.db, id))?.createdAt ?? now;
}

/**
 * The memory's hooks (ADR 0011, 0012). `turn.start` adds the profile to chat,
 * voice and the Edji's own turns (ADR 0019): never to a routine (a
 * notification must not see the person's data) nor to the light model. `turn.end` reads the finished turn
 * for new memories, after the reply.
 */
export function memoryHooks(deps: MemoryDeps = DEFAULT_DEPS): PluginHooks {
  return {
    async 'turn.start'(event, ctx) {
      // A turn where the Edji speaks on its own (ADR 0019) reads the profile too; it never writes memories.
      const s = event.origin.source;
      if (s !== 'chat' && s !== 'voice' && s !== 'proactive') return;
      const now = deps.now();
      const { facts, total } = await factsBefore(ctx.db, await profileCutoff(event, ctx, now), MAX_PROFILE_FACTS);
      const text = profileText(facts, total);
      return text ? { addInstructions: text } : undefined;
    },

    async 'turn.end'(event, ctx) {
      const added = await extractFromTurn(ctx.db, event, deps);
      if (added.length) ctx.notifyChanged();
    },
  };
}
