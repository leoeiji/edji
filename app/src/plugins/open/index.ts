import type { Plugin } from '@/core/plugin';
import { OPEN_MIGRATIONS } from './places';
import { openTools } from './tools';

/**
 * Abrir (ADR 0034): the agent opens things outside the app. A link or a
 * search goes to the browser, a route to Google Maps ("vamos pro trabalho"),
 * from the chat and from a voice session (which gives the screen to the app it
 * opens). Places with a name (casa, trabalho) are kept on the device. Tools
 * only, no screen; only `https:` links leave the app.
 */
export const openPlugin: Plugin = {
  id: 'open',
  name: 'Abrir',
  version: '1',
  enabledByDefault: true,
  tools: openTools(),
  migrations: OPEN_MIGRATIONS,
};
