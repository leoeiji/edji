import type { ComponentSpec, Surface } from '@/core/a2ui/types';
import { buildSurface } from '@/core/a2ui/validate';
import { graphOf } from './graph/convert';
import { familyOf, nodeTitle, triggerLine, type Family } from './graph/family';
import { describeTrigger, type DescribeContext } from './describe';
import type { Routine } from './types';

/**
 * The Rotinas component for chat screens (ADR 0016, 0044): the routine the agent just made or changed, as a short
 * path with "Ver grafo" and "Testar". The drawing is `chatComponents.ts`; the model never sees it.
 */

export type ProposalStep = { family: Family; title: string };
export type ProposalProps = { routineId: string; name: string; trigger: string; steps: ProposalStep[]; total: number; changed: boolean };

const FAMILIES: Family[] = ['gatilho', 'dados', 'condição', 'modelo', 'ação', 'saída'];
const MAX_STEPS = 5;
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

export const PROPOSAL: ComponentSpec<ProposalProps> = {
  type: 'routines.Proposal',
  validate: (raw) => {
    const { routineId, name, trigger, steps, total, changed } = raw;
    if (typeof routineId !== 'string' || !/^[\w-]{1,64}$/.test(routineId)) return 'routineId deve ser o id da rotina.';
    if (typeof name !== 'string' || !name.trim() || name.length > 80) return 'name deve ser um texto de até 80 caracteres.';
    if (typeof trigger !== 'string' || trigger.length > 120) return 'trigger deve ser um texto de até 120 caracteres.';
    if (!Array.isArray(steps) || steps.length > MAX_STEPS) return `steps deve ser uma lista de até ${MAX_STEPS}.`;
    if (typeof total !== 'number' || !Number.isInteger(total) || total < 0 || total > 100) return 'total deve ser um inteiro de 0 a 100.';
    const parsed: ProposalStep[] = [];
    for (const s of steps) {
      const o = (s ?? {}) as Record<string, unknown>;
      if (!FAMILIES.includes(o.family as Family) || typeof o.title !== 'string' || o.title.length > 60) return 'cada passo deve ter family e title.';
      parsed.push({ family: o.family as Family, title: o.title });
    }
    return { routineId, name, trigger, steps: parsed, total, changed: changed === true };
  },
  text: (p) => `Rotina “${p.name}”: ${p.trigger}, ${p.total} ${p.total === 1 ? 'passo' : 'passos'}.`,
};

export const ROUTINES_SPECS = [PROPOSAL];

/** The card after `routines.create` / `routines.update`: the trigger, the first nodes and the two buttons. */
export function proposalSurface(r: Routine, changed: boolean, ctx: DescribeContext): Surface {
  const graph = graphOf(r);
  const line = triggerLine(r.trigger, ctx);
  const props: ProposalProps = {
    routineId: r.id,
    name: clip(r.name, 80),
    trigger: clip(describeTrigger(r.trigger, ctx), 120),
    steps: [{ family: 'gatilho', title: clip(line.title, 60) }, ...graph.nodes.slice(0, MAX_STEPS - 1).map((n) => ({ family: familyOf(n), title: clip(nodeTitle(n), 60) }))],
    total: graph.nodes.length,
    changed,
  };
  return buildSurface(`rotina_${r.id}`, [
      { id: 'root', component: 'Column', children: ['proposal'] },
      { id: 'proposal', component: 'routines.Proposal', props: props as unknown as Record<string, unknown> },
    ], ROUTINES_SPECS);
}
