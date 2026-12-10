import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { asChain, graphOf } from '../graph/convert';
import type { Graph, Routine } from '../types';

/**
 * Stores [graph] as the routine's new body, through the native validation (it says why in Portuguese when it
 * refuses). A graph that is still a plain chain goes back as steps and actions, so the engine keeps running it
 * natively with the app closed (ADR 0044).
 */
export async function saveGraph(routine: Routine, graph: Graph): Promise<void> {
  if (!EdjiAssistant) throw new Error('Só funciona no app Android do Edji.');
  const chain = routine.graph ? null : asChain(graph);
  const draft = chain
    ? { name: routine.name, trigger: routine.trigger, steps: chain.steps, actions: chain.actions, examples: routine.examples }
    : { name: routine.name, trigger: routine.trigger, steps: [], actions: [], examples: [], graph };
  await EdjiAssistant.updateRoutine(routine.id, draft);
}

/** The graph a routine shows: its own, or its steps and actions read as a chain. */
export function graphForView(routine: Routine): Graph {
  return graphOf(routine);
}
