import type { PluginHooks } from '@/core/plugin';
import { NATIVE_SCREEN } from './native';
import { screenLine } from './screen';
import type { ScreenSource } from './types';

/** Adds the "Tela" line to voice turns while the session holds a screen (ADR 0025). Never to chat, routines or the Edji's own turns. */
export function screenHooks(source: ScreenSource = NATIVE_SCREEN): PluginHooks {
  return {
    async 'turn.start'(event) {
      const id = event.origin.voiceSessionId;
      if (event.origin.source !== 'voice' || !id) return;
      const snap = source.snapshot(id);
      const line = snap ? screenLine(snap) : null;
      return line ? { addContext: line } : undefined;
    },
  };
}
