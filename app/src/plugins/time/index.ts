import type { Plugin } from '@/core/plugin';
import { timeTools } from './tools';

/**
 * Tempo: date and time arithmetic for the agent. The core already tells the
 * model what "agora" is on every call; these tools count from there (next
 * Friday, days between, business days, national holidays), so dates are
 * computed by the app, never guessed. No tables, no screen, no network.
 */
export const timePlugin: Plugin = {
  id: 'time',
  name: 'Tempo',
  version: '1',
  enabledByDefault: true,
  tools: timeTools(),
};
