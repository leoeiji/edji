import type { Plugin } from '@/core/plugin';
import { toneHooks } from './hooks';
import { TONE_MIGRATIONS } from './store';
import { toneTools } from './tools';
import { ToneView } from './ToneView';

/**
 * Tom (ADR 0017): six levels from 0% to 100% (humor, irony, candor,
 * formality, detail, initiative), global, each band one fixed sentence in
 * the chat and voice instructions. The default sends nothing; money,
 * approvals, errors and health stay neutral whatever the tone.
 */
export const tonePlugin: Plugin = {
  id: 'tone',
  name: 'Tom',
  version: '1',
  enabledByDefault: true,
  tools: toneTools(),
  hooks: toneHooks(),
  view: { title: 'Tom', group: 'agent', Component: ToneView },
  migrations: TONE_MIGRATIONS,
};
