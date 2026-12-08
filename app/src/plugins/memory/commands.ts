import type { PluginCommand } from '@/core/commands';

/** Requests the person can type as slash commands while the plugin is on (ADR 0036). */
export const MEMORY_COMMANDS: PluginCommand[] = [
  { name: "lembrar", description: "Guarda algo na memória", arg: "o que lembrar", prompt: "Guarde na memória: $ARGUMENTS." },
];
