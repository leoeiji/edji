import type { PluginCommand } from '@/core/commands';

/** Requests the person can type as slash commands while the plugin is on (ADR 0037). */
export const NUTRITION_COMMANDS: PluginCommand[] = [
  { name: "comi", description: "Anota o que você comeu", arg: "o que comeu", prompt: "Anote o que comi: $ARGUMENTS. Leia antes a skill nutrition.log_meal." },
];
