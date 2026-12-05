import type { PluginHooks } from '@/core/plugin';
import { contextLine } from './context';
import { NATIVE_SIGNALS } from './native';
import { isSharing } from './store';
import type { SignalSource } from './types';

/**
 * Adds the "Contexto" line to chat, voice and the Edji's own turns (ADR 0018, 0019), on the newest
 * message next to the clock, so the instructions stay cacheable. Never to
 * routines, titles or the memory's extraction. Read on the device, no network
 * of its own; a failure to read just leaves the line out.
 */
export function contextHooks(source: SignalSource = NATIVE_SIGNALS, now: () => number = Date.now): PluginHooks {
  return {
    async 'turn.start'(event, ctx) {
      const s = event.origin.source;
      if (s !== 'chat' && s !== 'voice' && s !== 'proactive') return;
      if (!(await isSharing(ctx.db))) return;
      const line = contextLine(await source.currentContext(), now());
      return line ? { addContext: line } : undefined;
    },
  };
}
