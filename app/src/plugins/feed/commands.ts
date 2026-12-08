import type { PluginCommand } from '@/core/commands';

/** Requests the person can type as slash commands while the plugin is on (ADR 0037). */
export const FEED_COMMANDS: PluginCommand[] = [
  { name: "post", description: "Escreve um post a partir do que você mandar", arg: "assunto", prompt: "Escreva um post no Feed sobre: $ARGUMENTS. Leia antes a skill feed.write_post." },
];
