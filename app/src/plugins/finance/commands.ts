import type { PluginCommand } from '@/core/commands';

/** Requests the person can type as slash commands while the plugin is on (ADR 0037). */
export const FINANCE_COMMANDS: PluginCommand[] = [
  { name: "gasto", description: "Registra um gasto", arg: "valor e descrição", prompt: "Registre este gasto: $ARGUMENTS." },
];
