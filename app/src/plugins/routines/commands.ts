import type { PluginCommand } from '@/core/commands';

/** Requests the person can type as slash commands while the plugin is on (ADR 0037). */
export const ROUTINE_COMMANDS: PluginCommand[] = [
  { name: "rotina", description: "Cria uma rotina a partir do pedido", arg: "o que fazer", prompt: "Crie uma rotina: $ARGUMENTS. Leia antes a skill routines.create_routine." },
];
