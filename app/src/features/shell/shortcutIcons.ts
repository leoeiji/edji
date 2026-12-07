import type { IconName } from '@/ui';

const ICONS: Record<string, IconName> = {
  home: 'chat',
  nutrition: 'apple',
  finance: 'wallet',
  routines: 'clock',
  memory: 'memory',
  usage: 'bars',
  tone: 'mic',
  context: 'context',
  research: 'book',
  skills: 'book',
  mcp: 'plug',
  'group:agent': 'grid',
  'group:health': 'apple',
};

/** The bar's icon for a screen or group; a new plugin gets the grid until it has its own. */
export function shortcutIcon(key: string): IconName {
  return ICONS[key] ?? 'grid';
}
