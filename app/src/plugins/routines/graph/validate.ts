import {
  DraftError,
  ID,
  isRecord,
  oneOf,
  parseAction,
  parseStep,
  parseValue,
  template,
  text,
  type DraftContext,
  type Refs,
  type ValueType,
} from '../schema';
import {
  MAX_CONDITIONS,
  MAX_GRAPH_NODES,
  MAX_LOOP_ITEMS,
  TRIGGER_OUTPUTS,
  type Action,
  type ConditionRow,
  type FieldType,
  type Graph,
  type GraphNode,
  type JsNode,
  type Ref,
  type Step,
  type Template,
  type TriggerKind,
} from '../types';
import { operatorInfo, OPERATORS } from './conditions';

/** Step kinds the native pipeline runs, one node each (ADR 0005, 0019). */
export const NATIVE_STEP_KINDS = ['match', 'extract', 'number', 'when', 'after'] as const;
/** Action kinds the native side runs; `ask_agent` and `run_tool` go through the JS queue when native, and run inline in a graph. */
export const NATIVE_ACTION_KINDS = ['open_app', 'open_url', 'notify', 'speak', 'sound_mode'] as const;
export const JS_ACTION_KINDS = ['ask_agent', 'run_tool'] as const;
export const JS_KINDS = [
  'condition',
  'switch',
  'foreach',
  'limit',
  'split',
  'json',
  'format',
  'count',
  'join',
  'replace',
  'math',
  'set_var',
  'get_var',
  'wait',
  'ask_user',
  'http',
  'classify',
  'once',
  'stop',
] as const;

const STEP_KINDS: readonly string[] = NATIVE_STEP_KINDS;
const ACTION_KINDS: readonly string[] = [...NATIVE_ACTION_KINDS, ...JS_ACTION_KINDS];
const JS: readonly string[] = JS_KINDS;

export const GRAPH_ERRORS = {
  notObject: 'Não entendi o grafo da rotina.',
  empty: 'O grafo precisa de pelo menos um nó.',
  tooMany: `Um grafo pode ter no máximo ${MAX_GRAPH_NODES} nós.`,
  noStart: 'Falta dizer qual é o primeiro nó (start).',
  cycle: 'O grafo tem um ciclo. Para repetir, use o nó foreach.',
} as const;

const MAX_SWITCH_CASES = 6;
const MAX_LABELS = 8;
const MAX_OPTIONS = 4;
const MAX_TEXT = 40;
const PATH = /^[A-Za-z0-9_.[\]-]{0,100}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Exits a node must have, besides `next` and `onError`. */
export function exitsOf(node: GraphNode): string[] {
  switch (node.kind) {
    case 'condition':
      return ['true', 'false'];
    case 'switch':
      return [...node.cases.map((_, i) => `case_${i}`), 'default'];
    case 'foreach':
      return ['each'];
    case 'classify':
      return [...node.labels, 'default'];
    default:
      return [];
  }
}

/** Where each exit of [node] leads, `next` and `onError` included, in a stable order. */
export function linksOf(node: GraphNode): { via: string; to: string }[] {
  const out: { via: string; to: string }[] = [];
  for (const key of exitsOf(node)) {
    const to = node.branches?.[key];
    if (to) out.push({ via: key, to });
  }
  if (node.next) out.push({ via: 'next', to: node.next });
  if (node.onError) out.push({ via: 'onError', to: node.onError });
  return out;
}

export type ParsedGraph = {
  graph: Graph;
  /** Every reference the nodes produce, with its type: what examples may expect. */
  refs: Refs;
  /** The native-kind nodes in execution order, as the chain-shaped lists stored beside the graph. */
  steps: Step[];
  actions: Action[];
};

/**
 * Checks and normalizes a graph proposed by the agent (ADR 0044): known kinds,
 * valid ids, exits that exist, no cycles, every node reachable, and every
 * reference produced by a node that always runs before the one using it.
 * Throws [DraftError] with a short Portuguese reason.
 */
export function parseGraph(input: unknown, ctx: DraftContext, triggerKind: TriggerKind): ParsedGraph {
  if (!isRecord(input)) throw new DraftError(GRAPH_ERRORS.notObject);
  const rawNodes = input.nodes;
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) throw new DraftError(GRAPH_ERRORS.empty);
  if (rawNodes.length > MAX_GRAPH_NODES) throw new DraftError(GRAPH_ERRORS.tooMany);
  const ids = new Set<string>();
  for (const raw of rawNodes) {
    const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!ID.test(id) || id === 'input') throw new DraftError('Cada nó precisa de um id em snake_case, ex.: classify_mail.');
    if (ids.has(id)) throw new DraftError(`O id de nó ${id} se repete.`);
    ids.add(id);
  }
  const start = typeof input.start === 'string' ? input.start.trim() : '';
  if (!start) throw new DraftError(GRAPH_ERRORS.noStart);
  if (!ids.has(start)) throw new DraftError(`O primeiro nó ${start} não existe.`);

  // Pass 1: shape and exits, so pass 2 can walk the graph in order.
  const shallow = new Map<string, Record<string, unknown>>();
  for (const raw of rawNodes as Record<string, unknown>[]) shallow.set((raw.id as string).trim(), raw);
  const edges = new Map<string, { to: string; via: string }[]>();
  const preds = new Map<string, { from: string; via: string }[]>();
  for (const id of ids) preds.set(id, []);
  for (const [id, raw] of shallow) {
    const kind = typeof raw.kind === 'string' ? raw.kind : '';
    if (!STEP_KINDS.includes(kind) && !ACTION_KINDS.includes(kind) && !JS.includes(kind)) throw new DraftError(`Não conheço o tipo do nó ${id}.`);
    const list: { to: string; via: string }[] = [];
    const target = (value: unknown, via: string) => {
      if (value === undefined || value === null || value === '') return;
      if (typeof value !== 'string' || !ids.has(value)) throw new DraftError(`O nó ${id} leva a ${String(value)}, que não existe.`);
      if (value === id) throw new DraftError(GRAPH_ERRORS.cycle);
      list.push({ to: value, via });
    };
    target(raw.next, 'next');
    target(raw.onError, 'onError');
    if (raw.branches !== undefined && raw.branches !== null) {
      if (!isRecord(raw.branches)) throw new DraftError(`As saídas do nó ${id} não fazem sentido.`);
      for (const [key, v] of Object.entries(raw.branches)) target(v, key);
    }
    edges.set(id, list);
    for (const e of list) preds.get(e.to)!.push({ from: id, via: e.via });
  }

  // Order: Kahn from [start]; whatever is left over is a cycle or unreachable.
  const reachable = new Set<string>([start]);
  const queue = [start];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges.get(id)!) if (!reachable.has(e.to)) (reachable.add(e.to), queue.push(e.to));
  }
  for (const id of ids) if (!reachable.has(id)) throw new DraftError(`O nó ${id} não é alcançado a partir do primeiro. Ligue-o ou apague-o.`);
  const indegree = new Map<string, number>();
  for (const id of ids) indegree.set(id, preds.get(id)!.length);
  if ((indegree.get(start) ?? 0) > 0) throw new DraftError(GRAPH_ERRORS.cycle);
  const order: string[] = [];
  const ready = [start];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const e of edges.get(id)!) {
      const left = indegree.get(e.to)! - 1;
      indegree.set(e.to, left);
      if (left === 0) ready.push(e.to);
    }
  }
  if (order.length !== ids.size) throw new DraftError(GRAPH_ERRORS.cycle);

  // Pass 2: deep parse in order, with the references that always exist at each node.
  const base: Refs = new Map(TRIGGER_OUTPUTS[triggerKind].map((o) => [`input.${o}`, 'text' as ValueType]));
  const avail = new Map<string, Refs>();
  const produced = new Map<string, Refs>();
  const clean = new Map<string, GraphNode>();
  const allRefs: Refs = new Map(base);
  for (const id of order) {
    const incoming = preds.get(id)!;
    let scope: Refs;
    if (id === start) scope = new Map(base);
    else {
      scope = new Map();
      incoming.forEach((p, i) => {
        const through = contribution(p.from, p.via, avail.get(p.from)!, produced.get(p.from)!, clean.get(p.from)!);
        if (i === 0) for (const [k, v] of through) scope.set(k, v);
        else for (const k of [...scope.keys()]) if (through.get(k) !== scope.get(k)) scope.delete(k);
      });
    }
    avail.set(id, scope);
    const node = parseNode(shallow.get(id)!, id, scope, ctx, triggerKind);
    clean.set(id, node);
    const out = new Map<string, ValueType>();
    for (const [k, v] of nodeOutputs(node, scope)) {
      out.set(k, v);
      allRefs.set(k, v);
    }
    produced.set(id, out);
  }
  // A loop's body can't share nodes with what follows the loop: each pass would run the rest too.
  for (const node of clean.values()) {
    if (node.kind !== 'foreach') continue;
    const body = reach(node.branches?.each ?? null, edges);
    const after = reach(node.next ?? null, edges);
    for (const id of body) if (after.has(id)) throw new DraftError(`O nó ${id} está no laço ${node.id} e também depois dele. Separe o que repete do que vem depois.`);
  }

  const nodes = rawNodes.map((raw) => clean.get(((raw as Record<string, unknown>).id as string).trim())!);
  const ordered = order.map((id) => clean.get(id)!);
  const steps: Step[] = [];
  const actions: Action[] = [];
  for (const n of ordered) {
    if (STEP_KINDS.includes(n.kind)) steps.push(stripLinks(n) as Step);
    else if (ACTION_KINDS.includes(n.kind)) {
      const { id: _id, ...action } = stripLinks(n) as Record<string, unknown>;
      actions.push(action as unknown as Action);
    }
  }
  return { graph: { start, nodes }, refs: allRefs, steps, actions };
}

function stripLinks(node: GraphNode): Record<string, unknown> {
  const { next: _n, branches: _b, onError: _e, ...rest } = node as GraphNode & Record<string, unknown>;
  return rest;
}

function reach(from: string | null, edges: Map<string, { to: string }[]>): Set<string> {
  const seen = new Set<string>();
  const stack = from ? [from] : [];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges.get(id) ?? []) stack.push(e.to);
  }
  return seen;
}

/** What flows along one edge: the references available before the source, plus what it produced (a loop's item only inside the loop). */
function contribution(from: string, via: string, avail: Refs, produced: Refs, node: GraphNode): Refs {
  const out: Refs = new Map(avail);
  if (via === 'onError') return out;
  for (const [k, v] of produced) {
    if (node.kind === 'foreach' && via === 'next' && (k.endsWith('.output.item') || k.endsWith('.output.index'))) continue;
    out.set(k, v);
  }
  return out;
}

/** The references a node produces, given what it could read. */
function nodeOutputs(node: GraphNode, scope: Refs): Refs {
  const id = node.id;
  const out: Refs = new Map();
  const add = (name: string, type: ValueType) => out.set(`${id}.output.${name}`, type);
  switch (node.kind) {
    case 'extract':
      for (const [, group] of node.pattern.matchAll(/\(\?P?<([^>=!][^>]*)>/g)) add(group, 'text');
      break;
    case 'number':
      add('value', 'number');
      break;
    case 'ask_agent':
      if (node.reply === 'return') add('text', 'text');
      break;
    case 'run_tool':
      add('text', 'text');
      break;
    case 'foreach':
      add('item', 'text');
      add('index', 'number');
      add('count', 'number');
      break;
    case 'limit':
    case 'split':
      add('items', 'list');
      break;
    case 'json':
      add('value', node.as === 'list' ? 'list' : 'text');
      break;
    case 'format':
    case 'join':
    case 'replace':
      add('text', 'text');
      break;
    case 'count':
    case 'math':
      add('value', 'number');
      break;
    case 'get_var':
      add('value', 'text');
      break;
    case 'ask_user':
      add('answer', 'text');
      break;
    case 'http':
      add('status', 'number');
      add('body', 'text');
      break;
    case 'classify':
      add('label', 'text');
      break;
  }
  return out;
}

type Raw = Record<string, unknown>;

/** One node: its own fields (checked like the old steps and actions) plus its exits. */
function parseNode(raw: Raw, id: string, scope: Refs, ctx: DraftContext, triggerKind: TriggerKind): GraphNode {
  const kind = raw.kind as string;
  const refs: Refs = new Map(scope);
  let body: Record<string, unknown>;
  if (STEP_KINDS.includes(kind)) body = parseStep(raw, id, refs, ctx) as unknown as Record<string, unknown>;
  else if (ACTION_KINDS.includes(kind)) {
    body = { id, ...(parseAction(raw, refs, ctx, true) as unknown as Record<string, unknown>) };
    // Reachable only from a notification: the same dedup default as a chain routine already applies inside parseAction.
  } else body = parseJsNode(raw, id, refs, ctx) as unknown as Record<string, unknown>;
  const node = { ...body, id } as GraphNode;
  const next = linkOf(raw.next);
  if (next) node.next = next;
  const onError = linkOf(raw.onError);
  if (onError) node.onError = onError;
  if (typeof raw.title === 'string' && raw.title.trim()) node.title = raw.title.trim().slice(0, 40);
  const exits = exitsOf(node);
  const given = isRecord(raw.branches) ? raw.branches : {};
  if (exits.length) {
    const branches: Record<string, string | null> = {};
    for (const key of Object.keys(given)) if (!exits.includes(key)) throw new DraftError(`O nó ${id} não tem a saída ${key}. Use: ${exits.join(', ')}.`);
    for (const key of exits) branches[key] = linkOf(given[key]) ?? null;
    node.branches = branches;
  } else if (Object.keys(given).length) {
    throw new DraftError(`O nó ${id} (${kind}) não tem saídas além de next.`);
  }
  if (node.kind === 'foreach' && !node.branches?.each) throw new DraftError(`O laço ${id} precisa de uma saída each com o que repetir.`);
  void triggerKind;
  return node;
}

function linkOf(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function textIn(input: unknown, refs: Refs, id: string): Ref | Template {
  if (!isRecord(input)) throw new DraftError(`Falta o texto de entrada do nó ${id}.`);
  return parseValue(input.text, refs, false, `a entrada do nó ${id}`) as Ref | Template;
}

function listRef(input: unknown, refs: Refs, id: string, what: string): Ref {
  const v = isRecord(input) ? parseValue(input, refs, false, what) : null;
  if (!v || typeof v !== 'object' || !('ref' in v) || refs.get(v.ref) !== 'list') {
    throw new DraftError(`O nó ${id} precisa de uma lista em ${what}. Gere uma com split ou json (as: list).`);
  }
  return v;
}

function parseJsNode(raw: Raw, id: string, refs: Refs, ctx: DraftContext): JsNode {
  switch (raw.kind) {
    case 'condition': {
      const mode = raw.mode === undefined ? 'all' : oneOf(raw.mode, ['all', 'any'] as const, `O nó ${id} combina as linhas com all (E) ou any (OU).`);
      if (!Array.isArray(raw.rows) || raw.rows.length === 0) throw new DraftError(`A condição ${id} precisa de pelo menos uma linha.`);
      if (raw.rows.length > MAX_CONDITIONS) throw new DraftError(`A condição ${id} pode ter no máximo ${MAX_CONDITIONS} linhas.`);
      const rows = raw.rows.map((r, i) => parseRow(r, refs, id, i + 1));
      return { id, kind: 'condition', mode, rows };
    }
    case 'switch': {
      const value = parseValue(raw.value, refs, false, `o valor do nó ${id}`) as Ref | Template;
      const cases = stringList(raw.cases, 1, MAX_SWITCH_CASES, `Os casos do nó ${id}`);
      return { id, kind: 'switch', value, cases };
    }
    case 'foreach': {
      const items = listRef(raw.items, refs, id, 'items');
      const max = raw.max === undefined ? undefined : intIn(raw.max, 1, MAX_LOOP_ITEMS, `O máximo do laço ${id}`);
      return { id, kind: 'foreach', items, ...(max !== undefined ? { max } : {}) };
    }
    case 'limit': {
      const items = listRef(raw.items, refs, id, 'items');
      return { id, kind: 'limit', items, count: intIn(raw.count, 1, MAX_LOOP_ITEMS, `O limite do nó ${id}`) };
    }
    case 'split': {
      const separator = raw.separator === undefined ? 'lines' : oneOf(raw.separator, ['lines', 'comma', 'semicolon'] as const, `O nó ${id} separa por lines, comma ou semicolon.`);
      return { id, kind: 'split', input: { text: textIn(raw.input, refs, id) }, separator };
    }
    case 'json': {
      const path = typeof raw.path === 'string' ? raw.path.trim() : '';
      if (!PATH.test(path)) throw new DraftError(`O caminho do nó ${id} só aceita letras, números, ponto e [índice].`);
      const as = raw.as === undefined ? 'text' : oneOf(raw.as, ['text', 'list'] as const, `O nó ${id} devolve text ou list.`);
      return { id, kind: 'json', input: { text: textIn(raw.input, refs, id) }, path, as };
    }
    case 'count':
      return { id, kind: 'count', items: listRef(raw.items, refs, id, 'items') };
    case 'join': {
      const separator = raw.separator === undefined ? ', ' : typeof raw.separator === 'string' && raw.separator.length <= 10 ? raw.separator : null;
      if (separator === null) throw new DraftError(`O separador do nó ${id} tem até 10 letras.`);
      return { id, kind: 'join', items: listRef(raw.items, refs, id, 'items'), separator };
    }
    case 'replace': {
      const find = typeof raw.find === 'string' ? raw.find : '';
      const to = raw.with === undefined ? '' : raw.with;
      if (!find || find.length > 100 || typeof to !== 'string' || to.length > 100) throw new DraftError(`O nó ${id} troca um trecho de 1 a 100 letras por outro de até 100.`);
      return { id, kind: 'replace', input: { text: textIn(raw.input, refs, id) }, find, with: to };
    }
    case 'math': {
      const op = oneOf(raw.op, ['add', 'sub', 'mul', 'div'] as const, `O nó ${id} faz add, sub, mul ou div.`);
      const side = (v: unknown, name: string) => (typeof v === 'number' && Number.isFinite(v) ? v : (parseValue(v, refs, false, `o valor ${name} do nó ${id}`) as Ref | Template));
      return { id, kind: 'math', op, a: side(raw.a, 'a'), b: side(raw.b, 'b') };
    }
    case 'format':
      return { id, kind: 'format', template: template(raw.template, refs, `o texto do nó ${id}`) };
    case 'set_var': {
      const name = varName(raw.name, id);
      return { id, kind: 'set_var', name, value: parseValue(raw.value, refs, true, `o valor da variável ${name}`) };
    }
    case 'get_var': {
      const name = varName(raw.name, id);
      const def = raw.default === undefined ? undefined : text(raw.default, 200, 'x', `O padrão do nó ${id} é longo demais.`);
      return { id, kind: 'get_var', name, ...(def !== undefined ? { default: def } : {}) };
    }
    case 'wait': {
      const hasSeconds = raw.seconds !== undefined && raw.seconds !== null;
      const hasUntil = raw.until !== undefined && raw.until !== null;
      if (hasSeconds === hasUntil) throw new DraftError(`O nó ${id} espera por seconds ou até um horário until, só um dos dois.`);
      if (hasSeconds) return { id, kind: 'wait', seconds: intIn(raw.seconds, 1, 86_400, `A espera do nó ${id}`) };
      const until = typeof raw.until === 'string' ? raw.until.trim() : '';
      if (!TIME.test(until)) throw new DraftError(`Horário inválido no nó ${id}. Use HH:mm.`);
      return { id, kind: 'wait', until };
    }
    case 'ask_user': {
      const question = template(raw.question, refs, `a pergunta do nó ${id}`, 200);
      const options = stringList(raw.options, 2, MAX_OPTIONS, `As opções do nó ${id}`);
      return { id, kind: 'ask_user', question, options, timeoutMin: intIn(raw.timeoutMin ?? 60, 1, 1440, `O prazo do nó ${id}`) };
    }
    case 'http': {
      const method = raw.method === undefined ? 'GET' : oneOf(raw.method, ['GET', 'POST'] as const, `O nó ${id} usa GET ou POST.`);
      const url = template(raw.url, refs, `o endereço do nó ${id}`, 500);
      if (!/^https:\/\/[^/?#\s]+/i.test(url)) throw new DraftError(`O endereço do nó ${id} precisa começar com https://.`);
      if (blockedHost(url)) throw new DraftError(`O nó ${id} não pode chamar a rede do próprio aparelho ou da casa.`);
      const body = raw.body === undefined || raw.body === null || raw.body === '' ? undefined : template(raw.body, refs, `o corpo do nó ${id}`, 1000);
      if (body !== undefined && method === 'GET') throw new DraftError(`O nó ${id} é GET e não leva corpo.`);
      return { id, kind: 'http', method, url, ...(body !== undefined ? { body } : {}) };
    }
    case 'classify': {
      const labels = stringList(raw.labels, 2, MAX_LABELS, `As categorias do nó ${id}`);
      if (labels.includes('default')) throw new DraftError(`"default" é reservado no nó ${id}.`);
      const hint = raw.hint === undefined || raw.hint === '' ? undefined : text(raw.hint, 200, 'x', `A dica do nó ${id} é longa demais.`);
      return { id, kind: 'classify', input: { text: textIn(raw.input, refs, id) }, labels, ...(hint ? { hint } : {}) };
    }
    case 'once':
      return { id, kind: 'once', key: template(raw.key, refs, `a chave do nó ${id}`, 200), withinMin: intIn(raw.withinMin, 1, 10_080, `A janela do nó ${id}`) };
    case 'stop':
      return { id, kind: 'stop' };
    default:
      throw new DraftError(`Não conheço o tipo do nó ${id}.`);
  }
  void ctx;
}

function parseRow(raw: unknown, refs: Refs, id: string, n: number): ConditionRow {
  if (!isRecord(raw)) throw new DraftError(`Não entendi a linha ${n} da condição ${id}.`);
  const field = parseValue(raw.field, refs, false, `o campo da linha ${n}`);
  if (typeof field !== 'object' || !('ref' in field)) throw new DraftError(`O campo da linha ${n} precisa ser uma referência.`);
  const type = oneOf(raw.type, ['text', 'number', 'bool', 'date'] as const, `A linha ${n} da condição ${id} precisa de um tipo: text, number, bool ou date.`) as FieldType;
  const info = operatorInfo(type, String(raw.op));
  if (!info) {
    throw new DraftError(`Na linha ${n} da condição ${id}, o operador ${String(raw.op)} não existe para ${type}. Use: ${OPERATORS[type].map((o) => o.op).join(', ')}.`);
  }
  const row: ConditionRow = { field: field as Ref, type, op: raw.op as ConditionRow['op'] };
  if (info.needsValue) {
    row.value = operandOf(raw.value, refs, `o valor da linha ${n}`);
    if (raw.op === 'between') row.value2 = operandOf(raw.value2, refs, `o segundo valor da linha ${n}`);
  }
  return row;
}

function operandOf(v: unknown, refs: Refs, what: string): string | number | Ref {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length <= 200) return v;
  const parsed = parseValue(v, refs, false, what);
  if (typeof parsed === 'object' && 'ref' in parsed) return parsed;
  throw new DraftError(`Não entendi ${what}.`);
}

function stringList(v: unknown, min: number, max: number, what: string): string[] {
  if (!Array.isArray(v) || v.length < min || v.length > max) throw new DraftError(`${what} precisam ser de ${min} a ${max} textos.`);
  const out = v.map((x) => (typeof x === 'string' ? x.trim() : ''));
  if (out.some((x) => !x || x.length > MAX_TEXT)) throw new DraftError(`${what} precisam ter textos curtos (até ${MAX_TEXT} caracteres).`);
  if (new Set(out).size !== out.length) throw new DraftError(`${what} não podem se repetir.`);
  return out;
}

function intIn(v: unknown, min: number, max: number, what: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new DraftError(`${what} precisa ser um inteiro de ${min} a ${max}.`);
  return v;
}

function varName(v: unknown, id: string): string {
  const name = typeof v === 'string' ? v.trim() : '';
  if (!ID.test(name)) throw new DraftError(`A variável do nó ${id} precisa de um nome em snake_case.`);
  return name;
}

/** Hosts an HTTP node never calls: this phone, the home network and link-local addresses (no SSRF from notification text). */
export function blockedHost(url: string): boolean {
  const m = url.match(/^https:\/\/([^/?#:]+)/i);
  const host = (m?.[1] ?? '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  return host.startsWith('[') || host.includes(':');
}

