import type { Skill } from '@/core/skills/types';

/** Where a skill comes from: "Sistema", the plugin's name or "Minha". */
export function originLabel(origin: Skill['origin']): string {
  if (origin.kind === 'system') return 'Sistema';
  return origin.kind === 'plugin' ? origin.pluginName : 'Minha';
}
