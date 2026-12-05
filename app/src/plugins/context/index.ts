import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { Plugin } from '@/core/plugin';
import { ContextView } from './ContextView';
import { contextHooks } from './hooks';
import { CONTEXT_MIGRATIONS } from './store';
import { contextTools } from './tools';

/**
 * Contexto (ADR 0018): the phone's signals (Bluetooth, Wi-Fi, places, which
 * apps posted notifications and, with "Acesso ao uso", apps opened), logged
 * only on the device while the plugin is on, and a "Contexto" line on the
 * newest message of chat and voice turns. Off by default: turning it on is
 * the opt-in for recording.
 */
export const contextPlugin: Plugin = {
  id: 'context',
  name: 'Contexto',
  version: '1',
  enabledByDefault: false,
  tools: contextTools(),
  hooks: contextHooks(),
  view: { title: 'Contexto', group: 'agent', Component: ContextView },
  migrations: CONTEXT_MIGRATIONS,
  onEnabledChange: (enabled) => EdjiAssistant?.setSignalsRecording?.(enabled),
};
