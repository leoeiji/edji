import type { Plugin } from '@/core/plugin';

/** A side-panel destination: the chat, an enabled plugin view or a fixed screen. */
export type Destination = {
  key: string;
  title: string;
  /** `agent` items sit together under the panel's "Agente" group, `health` under "Saúde". */
  group?: 'agent' | 'health';
};

/** Title of the side panel's "Agente" group. */
export const AGENT_GROUP_TITLE = 'Agente';

/** Title of the side panel's "Saúde" group (Nutrição first). */
export const HEALTH_GROUP_TITLE = 'Saúde';

/** The skills screen, first item of the Agente group (ADR 0010). */
export const SKILLS: Destination = { key: 'skills', title: 'Skills', group: 'agent' };

/** MCP servers and their tools (ADR 0013), right after Skills in the Agente group. */
export const MCP: Destination = { key: 'mcp', title: 'MCP', group: 'agent' };

/** Slash commands (ADR 0037), after MCP in the Agente group. */
export const COMMANDS: Destination = { key: 'commands', title: 'Comandos', group: 'agent' };

/** The chat is home; the panel reaches it through the conversations, not as an item. */
export const HOME: Destination = { key: 'home', title: 'Conversa' };

export const FIXED: Destination[] = [
  { key: 'settings', title: 'Configurações' },
  { key: 'permissions', title: 'Permissões' },
];

/** True for the fixed screens (settings, permissions), which the panel sets apart below the rest. */
export function isFixed(d: Destination): boolean {
  return FIXED.some((f) => f.key === d.key);
}

/**
 * Home, then the Agente group (Skills, MCP and the plugin views that ask for
 * it, like Uso), then the Saúde group, then the other enabled plugin views,
 * then the fixed screens.
 */
export function destinationsFor(views: Plugin[]): Destination[] {
  const dest = (p: Plugin): Destination => ({ key: p.id, title: p.view!.title, ...(p.view!.group ? { group: p.view!.group } : {}) });
  const mapped = views.map(dest);
  return [
    HOME,
    SKILLS,
    MCP,
    COMMANDS,
    ...mapped.filter((d) => d.group === 'agent'),
    ...mapped.filter((d) => d.group === 'health'),
    ...mapped.filter((d) => !d.group),
    ...FIXED,
  ];
}
