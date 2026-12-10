import { MAX_LOOP_ITEMS, MAX_NODE_RUNS, type Action, type Graph, type GraphNode, type Ref, type Step, type Template, type Value } from '../types';
import { evalCondition, fold } from './conditions';
import { toText, type Json } from './values';

/** What one executed node left in the run log: the Execuções screen draws one row per entry (ADR 0044). */
export type NodeTrace = {
  id: string;
  kind: string;
  outcome: 'done' | 'skipped' | 'failed' | 'blocked' | 'waiting';
  /** Short, never the text of a notification. */
  detail?: string;
};

export type LoopFrame = { nodeId: string; items: Json[]; index: number };

/**
 * Everything a graph run needs to stop in the middle (a `wait`, a question to
 * the person) and go on later, as plain JSON: the native queue keeps it
 * between wake-ups.
 */
export type RunState = {
  cursor: string | null;
  /** By reference: `input.x`, `<node>.output.y`. */
  values: Record<string, Json>;
  stack: LoopFrame[];
  trace: NodeTrace[];
  /** Some node already did something visible, so ending is `done` and not a quiet skip. */
  acted: boolean;
  runs: number;
  waiting?: { kind: 'delay'; nodeId: string; at: number } | { kind: 'answer'; nodeId: string; deadline: number; answer?: string };
};

export type StepResult =
  | { outcome: 'pass'; outputs: Record<string, string | number>; unchecked?: boolean }
  | { outcome: 'skip'; reason: string }
  | { outcome: 'fail'; reason: string };

export type ActionResult = { outcome: 'done' | 'failed' | 'blocked'; detail: string };
export type ToolOutcome = { ok: boolean; reply: string; notify?: string };
export type AgentOutcome = { outcome: 'done' | 'failed' | 'blocked' | 'retry'; text: string; detail: string };
export type HttpRequest = { method: 'GET' | 'POST'; url: string; body?: string };

/** What a run may do, injected: the device and the agent in the app, fakes in tests. */
export type GraphEnv = {
  now(): number;
  /** A dry run (`routines.test`, examples): nothing leaves the device and unknown values fork the path. */
  dry: boolean;
  /** `match`, `extract`, `number`, `when`, `after`: the native pipeline, so RE2 runs the regex. */
  step(step: Step, values: Record<string, Json>): Promise<StepResult>;
  action(action: Action & { id: string }, values: Record<string, Json>): Promise<ActionResult>;
  tool(tool: string, args: Record<string, Json>): Promise<ToolOutcome>;
  agent(prompt: string, reply: 'silent' | 'notify' | 'conversation' | 'feed' | 'return'): Promise<AgentOutcome>;
  classify(text: string, labels: string[], hint: string | undefined): Promise<string | null>;
  http(request: HttpRequest): Promise<{ status: number; body: string } | null>;
  getVar(name: string): Promise<string | null>;
  setVar(name: string, value: string): Promise<void>;
  /** True when [key] was already seen in the last [withinMs]; records it otherwise. */
  seen(key: string, withinMs: number): Promise<boolean>;
  /** Shows the question with one button per option; the answer comes back as `state.waiting.answer`. */
  ask(question: string, options: string[], nodeId: string): Promise<void>;
};

export type RunOutcome =
  | { status: 'done' | 'skipped' | 'failed' | 'blocked' | 'retry'; detail: string; state: RunState; failedAt?: string }
  | { status: 'suspended'; until: number; state: RunState }
  /** Dry runs only: a condition that can't be decided takes every exit. */
  | { status: 'fork'; targets: string[]; state: RunState };

const PLACEHOLDER = /\{([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)\}/g;
/** Longest HTTP body kept as a value. */
const MAX_BODY = 8000;
const MAX_VAR = 2000;

export function startState(graph: Graph, input: Record<string, string>): RunState {
  const values: Record<string, Json> = {};
  for (const [k, v] of Object.entries(input)) values[`input.${k}`] = v;
  return { cursor: graph.start, values, stack: [], trace: [], acted: false, runs: 0 };
}

/** Text with `{ref}` placeholders filled; unknown ones stay as typed. */
export function fill(template: string, values: Record<string, Json>): string {
  return template.replace(PLACEHOLDER, (m, ref: string) => (values[ref] === undefined ? m : toText(values[ref])));
}

export function resolve(v: Value | Ref | Template | undefined, values: Record<string, Json>): Json | undefined {
  if (v === undefined) return undefined;
  if (typeof v === 'object' && v !== null) {
    if ('ref' in v) return values[v.ref];
    if ('template' in v) return fill(v.template, values);
  }
  return v as Json;
}

/** Runs [graph] from [state] until it ends, suspends or (in a dry run) forks. Never throws. */
export async function runGraph(graph: Graph, state: RunState, env: GraphEnv): Promise<RunOutcome> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const ended = (status: 'done' | 'skipped' | 'failed' | 'blocked' | 'retry', detail: string, failedAt?: string): RunOutcome => ({
    status,
    detail,
    state,
    ...(failedAt ? { failedAt } : {}),
  });

  /** Moves on after a node: [next], or the next pass of the loop when a path ends inside one. */
  const advance = (next: string | null | undefined) => {
    if (next) {
      state.cursor = next;
      return;
    }
    while (state.stack.length) {
      const frame = state.stack[state.stack.length - 1];
      frame.index += 1;
      const loop = byId.get(frame.nodeId) as Extract<GraphNode, { kind: 'foreach' }>;
      if (frame.index < frame.items.length) {
        setItem(loop.id, frame);
        state.cursor = loop.branches?.each ?? null;
        return;
      }
      state.stack.pop();
      if (loop.next) {
        state.cursor = loop.next;
        return;
      }
    }
    state.cursor = null;
  };
  const setItem = (id: string, frame: LoopFrame) => {
    state.values[`${id}.output.item`] = frame.items[frame.index];
    state.values[`${id}.output.index`] = frame.index + 1;
    state.values[`${id}.output.count`] = frame.items.length;
  };
  const trace = (node: GraphNode, outcome: NodeTrace['outcome'], detail?: string) => {
    state.trace.push({ id: node.id, kind: node.kind, outcome, ...(detail ? { detail } : {}) });
  };
  /** A failed node goes to its `onError` exit when it has one, otherwise the run fails. */
  const failed = (node: GraphNode, reason: string): RunOutcome | null => {
    trace(node, 'failed', reason);
    if (node.onError) {
      state.values[`${node.id}.output.error`] = reason;
      state.cursor = node.onError;
      return null;
    }
    return ended('failed', reason, node.id);
  };

  while (state.cursor) {
    const node = byId.get(state.cursor);
    if (!node) return ended('failed', `O nó ${state.cursor} não existe.`);
    if (++state.runs > MAX_NODE_RUNS) return ended('failed', 'A rotina passou do limite de passos.', node.id);
    const v = state.values;
    try {
      switch (node.kind) {
        case 'match':
        case 'extract':
        case 'number':
        case 'when':
        case 'after': {
          const r = await env.step(node as Step, v);
          if (r.outcome === 'skip') {
            trace(node, 'skipped', r.reason);
            state.cursor = null;
            state.stack = [];
            return ended(state.acted ? 'done' : 'skipped', r.reason);
          }
          if (r.outcome === 'fail') {
            const out = failed(node, r.reason);
            if (out) return out;
            break;
          }
          for (const [k, val] of Object.entries(r.outputs)) v[`${node.id}.output.${k}`] = val;
          trace(node, 'done', r.unchecked ? 'não avaliado no teste' : undefined);
          advance(node.next);
          break;
        }
        case 'open_app':
        case 'open_url':
        case 'notify':
        case 'speak':
        case 'sound_mode': {
          const r = await env.action(node as Action & { id: string }, v);
          if (r.outcome === 'blocked') {
            trace(node, 'blocked', r.detail);
            return ended('blocked', r.detail, node.id);
          }
          if (r.outcome === 'failed') {
            const out = failed(node, r.detail);
            if (out) return out;
            break;
          }
          state.acted = true;
          trace(node, 'done', r.detail);
          advance(node.next);
          break;
        }
        case 'run_tool': {
          if (env.dry) {
            trace(node, 'done', `${node.tool}: não roda no teste`);
            advance(node.next);
            break;
          }
          const args: Record<string, Json> = {};
          for (const [k, raw] of Object.entries(node.input)) args[k] = resolve(raw, v) ?? null;
          const r = await env.tool(node.tool, args);
          if (!r.ok) {
            const out = failed(node, r.reply.slice(0, 120));
            if (out) return out;
            break;
          }
          v[`${node.id}.output.text`] = r.reply;
          if (r.notify) await env.action({ id: node.id, kind: 'notify', text: r.notify }, v);
          state.acted = true;
          trace(node, 'done', `${node.tool}: feito`);
          advance(node.next);
          break;
        }
        case 'ask_agent': {
          if (env.dry) {
            trace(node, 'done', 'o agente não é chamado no teste');
            advance(node.next);
            break;
          }
          const prompt = fill(node.prompt, v);
          const r = await env.agent(prompt, node.reply);
          if (r.outcome === 'retry') {
            // Stays on this node: the retry runs only the agent again.
            trace(node, 'waiting', r.detail);
            return ended('retry', r.detail);
          }
          if (r.outcome === 'blocked') {
            trace(node, 'blocked', r.detail);
            return ended('blocked', r.detail, node.id);
          }
          if (r.outcome === 'failed') {
            const out = failed(node, r.detail);
            if (out) return out;
            break;
          }
          if (node.reply === 'return') v[`${node.id}.output.text`] = r.text;
          state.acted = true;
          trace(node, 'done', r.detail);
          advance(node.next);
          break;
        }
        case 'condition': {
          const result = evalCondition(node.mode, node.rows, v, env.now());
          if (result === null && env.dry) {
            trace(node, 'done', 'depende do momento: os dois caminhos');
            const targets = [node.branches?.true, node.branches?.false].filter((t): t is string => !!t);
            state.cursor = null;
            if (!targets.length) {
              advance(null);
              break;
            }
            return { status: 'fork', targets, state };
          }
          const yes = result === true;
          trace(node, 'done', yes ? 'verdadeiro' : 'falso');
          advance(node.branches?.[yes ? 'true' : 'false']);
          break;
        }
        case 'switch': {
          const raw = resolve(node.value, v);
          if (raw === undefined && env.dry) {
            const targets = [...node.cases.map((_, i) => node.branches?.[`case_${i}`]), node.branches?.default].filter((t): t is string => !!t);
            trace(node, 'done', 'depende do momento: todos os caminhos');
            state.cursor = null;
            if (!targets.length) {
              advance(null);
              break;
            }
            return { status: 'fork', targets, state };
          }
          const value = fold(toText(raw));
          const hit = node.cases.findIndex((c) => fold(c) === value);
          trace(node, 'done', hit >= 0 ? node.cases[hit] : 'nenhum caso');
          advance(node.branches?.[hit >= 0 ? `case_${hit}` : 'default']);
          break;
        }
        case 'classify': {
          const text = toText(resolve(node.input.text, v));
          if (env.dry) {
            trace(node, 'done', 'depende do modelo: todos os caminhos');
            const targets = [...node.labels.map((l) => node.branches?.[l]), node.branches?.default].filter((t): t is string => !!t);
            state.cursor = null;
            if (!targets.length) {
              advance(null);
              break;
            }
            return { status: 'fork', targets, state };
          }
          const label = await env.classify(text, node.labels, node.hint);
          const known = label !== null && node.labels.includes(label);
          v[`${node.id}.output.label`] = known ? label : 'default';
          trace(node, 'done', known ? label : 'sem categoria');
          advance(node.branches?.[known ? label : 'default']);
          break;
        }
        case 'foreach': {
          const raw = v[node.items.ref];
          const list = Array.isArray(raw) ? raw : raw === undefined && env.dry ? [null] : [];
          const items = list.slice(0, Math.min(node.max ?? 20, MAX_LOOP_ITEMS));
          trace(node, 'done', `${items.length} itens`);
          if (!items.length) {
            advance(node.next);
            break;
          }
          const frame: LoopFrame = { nodeId: node.id, items, index: 0 };
          state.stack.push(frame);
          if (raw === undefined) delete v[`${node.id}.output.item`];
          else setItem(node.id, frame);
          state.cursor = node.branches?.each ?? null;
          if (!state.cursor) advance(null);
          break;
        }
        case 'limit': {
          const raw = v[node.items.ref];
          v[`${node.id}.output.items`] = Array.isArray(raw) ? raw.slice(0, node.count) : [];
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'split': {
          const text = toText(resolve(node.input.text, v));
          const sep = node.separator === 'lines' ? /\r?\n/ : node.separator === 'comma' ? ',' : ';';
          v[`${node.id}.output.items`] = text.split(sep).map((x) => x.trim()).filter(Boolean);
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'json': {
          const text = toText(resolve(node.input.text, v));
          const found = pick(text, node.path);
          if (found === undefined) {
            const out = failed(node, 'O JSON não tem esse caminho.');
            if (out) return out;
            break;
          }
          v[`${node.id}.output.value`] = node.as === 'list' ? (Array.isArray(found) ? (found as Json[]) : [found]) : Array.isArray(found) ? toText(found) : found;
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'count': {
          const raw = v[node.items.ref];
          v[`${node.id}.output.value`] = Array.isArray(raw) ? raw.length : 0;
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'join': {
          const raw = v[node.items.ref];
          v[`${node.id}.output.text`] = Array.isArray(raw) ? raw.map((x) => toText(x)).join(node.separator) : '';
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'replace': {
          v[`${node.id}.output.text`] = toText(resolve(node.input.text, v)).split(node.find).join(node.with);
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'math': {
          const num = (x: Ref | Template | number) => (typeof x === 'number' ? x : Number(toText(resolve(x, v) ?? '').replace(',', '.')));
          const a = num(node.a);
          const b = num(node.b);
          const out = node.op === 'add' ? a + b : node.op === 'sub' ? a - b : node.op === 'mul' ? a * b : b === 0 ? NaN : a / b;
          if (!Number.isFinite(out)) {
            const failure = failed(node, node.op === 'div' && b === 0 ? 'Divisão por zero.' : 'A conta não tem número.');
            if (failure) return failure;
            break;
          }
          v[`${node.id}.output.value`] = Math.round(out * 1e6) / 1e6;
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'format':
          v[`${node.id}.output.text`] = fill(node.template, v);
          trace(node, 'done');
          advance(node.next);
          break;
        case 'set_var': {
          const value = toText(resolve(node.value, v) ?? '').slice(0, MAX_VAR);
          if (!env.dry) await env.setVar(node.name, value);
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'get_var': {
          const stored = env.dry ? null : await env.getVar(node.name);
          v[`${node.id}.output.value`] = stored ?? node.default ?? '';
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'once': {
          const key = fill(node.key, v);
          if (!env.dry && (await env.seen(key, node.withinMin * 60_000))) {
            trace(node, 'skipped', 'já visto');
            state.cursor = null;
            state.stack = [];
            return ended(state.acted ? 'done' : 'skipped', 'Já tratado há pouco');
          }
          trace(node, 'done');
          advance(node.next);
          break;
        }
        case 'wait': {
          if (env.dry) {
            trace(node, 'done', 'não espera no teste');
            advance(node.next);
            break;
          }
          const w = state.waiting;
          if (w?.kind === 'delay' && w.nodeId === node.id) {
            if (env.now() < w.at) return { status: 'suspended', until: w.at, state };
            state.waiting = undefined;
            trace(node, 'done');
            advance(node.next);
            break;
          }
          const at = node.seconds !== undefined ? env.now() + node.seconds * 1000 : nextClock(node.until!, env.now());
          state.waiting = { kind: 'delay', nodeId: node.id, at };
          return { status: 'suspended', until: at, state };
        }
        case 'ask_user': {
          if (env.dry) {
            trace(node, 'done', 'não pergunta no teste');
            advance(node.next);
            break;
          }
          const w = state.waiting;
          if (w?.kind === 'answer' && w.nodeId === node.id) {
            if (w.answer === undefined && env.now() < w.deadline) return { status: 'suspended', until: w.deadline, state };
            v[`${node.id}.output.answer`] = w.answer ?? 'timeout';
            state.waiting = undefined;
            state.acted = true;
            trace(node, 'done', w.answer === undefined ? 'sem resposta' : 'respondida');
            advance(node.next);
            break;
          }
          await env.ask(fill(node.question, v), node.options, node.id);
          const deadline = env.now() + node.timeoutMin * 60_000;
          state.waiting = { kind: 'answer', nodeId: node.id, deadline };
          return { status: 'suspended', until: deadline, state };
        }
        case 'http': {
          if (env.dry) {
            trace(node, 'done', 'não chama a rede no teste');
            advance(node.next);
            break;
          }
          const url = fill(node.url, v);
          const r = await env.http({ method: node.method, url, ...(node.body !== undefined ? { body: fill(node.body, v) } : {}) });
          if (!r) {
            const out = failed(node, 'A chamada HTTP falhou.');
            if (out) return out;
            break;
          }
          v[`${node.id}.output.status`] = r.status;
          v[`${node.id}.output.body`] = r.body.slice(0, MAX_BODY);
          trace(node, r.status >= 200 && r.status < 300 ? 'done' : 'failed', `HTTP ${r.status}`);
          advance(node.next);
          break;
        }
        case 'stop':
          trace(node, 'done');
          state.cursor = null;
          state.stack = [];
          return ended(state.acted ? 'done' : 'skipped', 'Parou');
        default: {
          const out = failed(node, 'Tipo de nó desconhecido.');
          if (out) return out;
        }
      }
    } catch {
      const out = failed(node, `Algo falhou em ${node.id}.`);
      if (out) return out;
    }
  }
  return ended(state.acted ? 'done' : 'skipped', state.acted ? 'Concluída' : 'Nada a fazer');
}

/** The next local time `HH:mm` at or after [now], as epoch ms (tomorrow when today's has passed). */
export function nextClock(until: string, now: number): number {
  const [h, m] = until.split(':').map(Number);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** `a.b[0].c` into parsed JSON text; undefined when the text isn't JSON or the path is missing. */
export function pick(text: string, path: string): Json | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parts = path.split(/[.[\]]/).filter(Boolean);
  let cur: unknown = data;
  for (const p of parts) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  if (cur === undefined) return undefined;
  return normalize(cur);
}

function normalize(x: unknown): Json {
  if (x === null || typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') return x;
  if (Array.isArray(x)) return x.map(normalize);
  return JSON.stringify(x).slice(0, MAX_VAR);
}

/** One path of a dry run: the nodes it went through and how it ended. */
export type DryPath = { trace: NodeTrace[]; status: 'done' | 'skipped' | 'failed' | 'blocked' | 'retry' | 'suspended'; detail: string; values: Record<string, Json> };

/**
 * Walks the graph on [input] without doing anything (`routines.test`): known
 * conditions pick their exit, unknown ones (a tool's answer, the model's, the
 * moment) take all of them, up to [maxPaths] paths.
 */
export async function dryRun(graph: Graph, input: Record<string, string>, env: GraphEnv, maxPaths = 8): Promise<DryPath[]> {
  const paths: DryPath[] = [];
  const walk = async (state: RunState): Promise<void> => {
    if (paths.length >= maxPaths) return;
    const out = await runGraph(graph, state, env);
    if (out.status === 'fork') {
      for (const target of out.targets) {
        const copy = JSON.parse(JSON.stringify(out.state)) as RunState;
        copy.cursor = null;
        // Entering the target as a fresh cursor keeps the stack, so loops still end properly.
        copy.cursor = target;
        await walk(copy);
      }
      return;
    }
    paths.push({
      trace: out.state.trace,
      status: out.status === 'suspended' ? 'suspended' : out.status,
      detail: out.status === 'suspended' ? 'espera' : out.detail,
      values: out.state.values,
    });
  };
  await walk(startState(graph, input));
  return paths;
}
