import { MAX_ACTIONS, MAX_STEPS, type Action, type Graph, type GraphNode, type Routine, type RoutineDraft, type Step } from '../types';
import { JS_KINDS, NATIVE_ACTION_KINDS, NATIVE_STEP_KINDS } from './validate';

// Read lazily: `validate` imports `schema`, which imports this file, so the constants may not exist yet at load.
const isNative = (kind: string): boolean => ([...NATIVE_STEP_KINDS, ...NATIVE_ACTION_KINDS, 'ask_agent', 'run_tool'] as string[]).includes(kind);

/**
 * A schema 2 routine read as a graph (ADR 0044): the steps and then the actions
 * as a chain, in the order they ran. Nothing is stored; a routine with a
 * `graph` is returned as it is. Actions had no ids, so they get `action_N`.
 */
export function graphOf(routine: Pick<RoutineDraft, 'steps' | 'actions' | 'graph'>): Graph {
  if (routine.graph) return routine.graph;
  return chainGraph(routine.steps, routine.actions);
}

export function chainGraph(steps: Step[], actions: Action[]): Graph {
  const used = new Set(steps.map((s) => s.id));
  const nodes: GraphNode[] = [...steps] as GraphNode[];
  let n = 0;
  for (const a of actions) {
    let id: string;
    do id = `action_${++n}`;
    while (used.has(id));
    used.add(id);
    nodes.push({ ...a, id } as GraphNode);
  }
  const linked = nodes.map((node, i) => ({ ...node, ...(i < nodes.length - 1 ? { next: nodes[i + 1].id } : {}) }) as GraphNode);
  return { start: linked[0]?.id ?? null, nodes: linked };
}

/**
 * The inverse of [chainGraph]: when a graph is only native steps followed by
 * native actions in one line, it can be stored as a schema 2 routine, which
 * the native engine runs with the app closed. Null when it needs the graph.
 */
export function asChain(graph: Graph): { steps: Step[]; actions: Action[] } | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const steps: Step[] = [];
  const actions: Action[] = [];
  const seen = new Set<string>();
  let cursor = graph.start;
  while (cursor) {
    if (seen.has(cursor)) return null;
    seen.add(cursor);
    const node = byId.get(cursor);
    if (!node || !isNative(node.kind) || node.branches || node.onError || node.title) return null;
    const { next, branches: _b, onError: _e, ...rest } = node as GraphNode & Record<string, unknown>;
    const isStep = (NATIVE_STEP_KINDS as readonly string[]).includes(node.kind);
    if (isStep) {
      if (actions.length) return null;
      steps.push(rest as unknown as Step);
    } else {
      if (node.kind === 'ask_agent' && node.reply === 'return') return null;
      const { id: _id, ...action } = rest;
      actions.push(action as unknown as Action);
    }
    cursor = (next as string | null | undefined) ?? null;
  }
  if (seen.size !== graph.nodes.length || steps.length > MAX_STEPS || actions.length > MAX_ACTIONS || actions.length === 0) return null;
  return { steps, actions };
}

/** Whether a node kind only the JS runtime can run. */
export function isJsKind(kind: string): boolean {
  return (JS_KINDS as readonly string[]).includes(kind);
}

/** The routine as the screens and tools read it: schema 2 routines gain the chain graph. */
export function withGraph<T extends Pick<Routine, 'steps' | 'actions' | 'graph'>>(routine: T): T & { graph: Graph } {
  return { ...routine, graph: graphOf(routine) };
}
