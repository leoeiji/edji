import type { ToolPart } from '@/agent/agent';
import { formatDuration } from './chatView';

/** The trail line of a run of calls, folded: who was asked and how it went ("Agenda e Gastos", "4 passos · 3,8 s"). */
export type TrailSummary = { title: string; detail: string; failed: number };

/**
 * [pluginOf] names the plugin of a call ("Agenda"); skills read are steps
 * too, but only name the line when nothing else ran. Pure: no model, no cost.
 */
export function trailSummary(steps: ToolPart[], pluginOf: (name: string) => string): TrailSummary {
  const all = unique(steps.map((s) => pluginOf(s.name)));
  const named = steps.some((s) => s.name !== 'skills.load') ? unique(steps.filter((s) => s.name !== 'skills.load').map((s) => pluginOf(s.name))) : all;
  const failed = steps.filter((s) => s.state === 'failed').length;
  const count = steps.length === 1 ? '1 passo' : `${steps.length} passos`;
  const ms = steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0);
  const detail = failed > 0 ? `${failed} de ${steps.length} ${failed === 1 ? 'falhou' : 'falharam'}` : ms > 0 ? `${count} · ${formatDuration(ms)}` : count;
  return { title: joinNames(named), detail, failed };
}

/** "A", "A e B", "A, B e C", "A, B e mais 3". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length > 3) return `${names.slice(0, 2).join(', ')} e mais ${names.length - 2}`;
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}
