import type { PluginCommand } from '@/core/commands';

/** Requests the person can type as slash commands while the plugin is on (ADR 0037). */
export const RESEARCH_COMMANDS: PluginCommand[] = [
  { name: "pesquisar", description: "Pesquisa na web e explica", arg: "assunto", prompt: "Pesquise na web e explique: $ARGUMENTS. Leia antes a skill research.explain." },
];
