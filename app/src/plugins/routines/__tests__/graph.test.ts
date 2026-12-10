import type { Tool } from '@/core/plugin';
import { parseRoutineDraft } from '../schema';
import { asChain, chainGraph, graphOf } from '../graph/convert';
import { evalCondition, evalRow, OPERATORS } from '../graph/conditions';
import { dryRun, fill, nextClock, pick, runGraph, startState, type GraphEnv, type RunState, type StepResult } from '../graph/run';
import { blockedHost } from '../graph/validate';
import type { Graph, GraphNode } from '../types';

const notifyTool: Pick<Tool, 'name' | 'parameters' | 'routineAction'> = {
  name: 'finance.add',
  routineAction: true,
  parameters: { type: 'object', properties: { amount: { type: 'number' }, description: { type: 'string' } }, required: ['amount'] },
};
const ctx = { placeIds: ['home'], tools: [notifyTool] };
const nubank = { kind: 'notification', packageName: 'com.nu.production', appLabel: 'Nubank' };
const clock = { kind: 'time', at: '08:00', days: [] };

const parse = (graph: unknown, trigger: unknown = nubank) => parseRoutineDraft({ name: 'Teste', trigger, graph }, ctx);
const reason = (graph: unknown, trigger: unknown = nubank) => {
  const r = parse(graph, trigger);
  return r.ok ? null : r.reason;
};

/** Gasto alto: extract the amount, branch on it, tell the person. */
const spend = {
  start: 'amount',
  nodes: [
    { id: 'amount', kind: 'extract', input: { text: { ref: 'input.notification_message' } }, pattern: 'R\\$ (?<value>[\\d.,]+)', next: 'big' },
    {
      id: 'big',
      kind: 'condition',
      mode: 'all',
      rows: [{ field: { ref: 'amount.output.value' }, type: 'number', op: 'gt', value: 200 }],
      branches: { true: 'warn', false: null },
    },
    { id: 'warn', kind: 'notify', text: 'Gasto alto: {amount.output.value}' },
  ],
};

describe('parseGraph through parseRoutineDraft', () => {
  it('accepts a branching graph and derives the native steps and actions', () => {
    const r = parse(spend);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.graph?.start).toBe('amount');
    expect(r.draft.steps.map((s) => s.id)).toEqual(['amount']);
    expect(r.draft.actions).toEqual([{ kind: 'notify', text: 'Gasto alto: {amount.output.value}' }]);
  });

  it('stores a plain native chain as schema 2, with no graph', () => {
    const r = parse({
      start: 'a',
      nodes: [
        { id: 'a', kind: 'match', input: { text: { ref: 'input.notification_message' } }, contains: 'compra', next: 'b' },
        { id: 'b', kind: 'notify', text: 'Compra' },
      ],
    });
    expect(r.ok && r.draft.graph).toBeUndefined();
    expect(r.ok && r.draft.actions).toHaveLength(1);
  });

  it('rejects unknown kinds, missing exits and unreachable nodes', () => {
    expect(reason({ start: 'a', nodes: [{ id: 'a', kind: 'teleport' }] })).toMatch(/Não conheço o tipo/);
    expect(reason({ start: 'a', nodes: [{ id: 'a', kind: 'notify', text: 'x', next: 'zzz' }] })).toMatch(/não existe/);
    expect(
      reason({ start: 'a', nodes: [{ id: 'a', kind: 'notify', text: 'x' }, { id: 'b', kind: 'notify', text: 'y' }] }),
    ).toMatch(/não é alcançado/);
  });

  it('rejects cycles and points loops to foreach', () => {
    const nodes = [
      { id: 'a', kind: 'notify', text: 'x', next: 'b' },
      { id: 'b', kind: 'notify', text: 'y', next: 'a' },
    ];
    expect(reason({ start: 'a', nodes })).toMatch(/ciclo/);
  });

  it('only lets a node read what always runs before it', () => {
    const graph = {
      start: 'c',
      nodes: [
        { id: 'c', kind: 'condition', rows: [{ field: { ref: 'input.notification_title' }, type: 'text', op: 'contains', value: 'a' }], branches: { true: 'x', false: 'y' } },
        { id: 'x', kind: 'extract', input: { text: { ref: 'input.notification_message' } }, pattern: '(?<v>\\d+)', next: 'z' },
        { id: 'y', kind: 'notify', text: 'não', next: 'z' },
        { id: 'z', kind: 'notify', text: 'valor {x.output.v}' },
      ],
    };
    expect(reason(graph)).toMatch(/x\.output\.v/);
  });

  it('checks operators against the field type', () => {
    const row = (type: string, op: string) => ({
      start: 'c',
      nodes: [{ id: 'c', kind: 'condition', rows: [{ field: { ref: 'input.notification_title' }, type, op, value: 'x' }], branches: { true: null, false: null } }],
    });
    expect(reason(row('text', 'gt'))).toMatch(/operador gt não existe para text/);
    expect(reason(row('number', 'gt'))).toBeNull();
    expect(reason(row('bool', 'contains'))).toMatch(/não existe para bool/);
  });

  it('needs a list for foreach and keeps the loop body apart from what follows', () => {
    const nodes = (extra: object[]) => [
      { id: 'lines', kind: 'split', input: { text: { ref: 'input.notification_message' } }, separator: 'lines', next: 'each' },
      { id: 'each', kind: 'foreach', items: { ref: 'lines.output.items' }, branches: { each: 'say' }, ...extra[0] },
      { id: 'say', kind: 'notify', text: '{each.output.item}', ...extra[1] },
      ...extra.slice(2),
    ];
    expect(reason({ start: 'lines', nodes: nodes([{ next: 'done' }, {}, { id: 'done', kind: 'notify', text: 'fim' }]) })).toBeNull();
    expect(reason({ start: 'lines', nodes: nodes([{ next: 'done' }, { next: 'done' }, { id: 'done', kind: 'notify', text: 'fim' }]) })).toMatch(/no laço each e também depois/);
    expect(
      reason({ start: 'each', nodes: [{ id: 'each', kind: 'foreach', items: { ref: 'input.notification_message' }, branches: { each: null } }] }),
    ).toMatch(/precisa de uma lista/);
  });

  it('keeps the loop item out of what follows the loop', () => {
    const graph = {
      start: 'lines',
      nodes: [
        { id: 'lines', kind: 'split', input: { text: { ref: 'input.notification_message' } }, next: 'each' },
        { id: 'each', kind: 'foreach', items: { ref: 'lines.output.items' }, branches: { each: 'say' }, next: 'after' },
        { id: 'say', kind: 'notify', text: '{each.output.item}' },
        { id: 'after', kind: 'notify', text: 'último {each.output.item}' },
      ],
    };
    expect(reason(graph)).toMatch(/each\.output\.item/);
  });

  it('refuses http to this phone or the home network, and plain http', () => {
    const http = (url: string) => ({ start: 'h', nodes: [{ id: 'h', kind: 'http', method: 'GET', url }] });
    expect(reason(http('https://api.exemplo.com/x'))).toBeNull();
    expect(reason(http('http://api.exemplo.com/x'))).toMatch(/https/);
    expect(reason(http('https://192.168.0.10/x'))).toMatch(/rede do próprio aparelho/);
    expect(reason(http('https://localhost/x'))).toMatch(/rede do próprio aparelho/);
    expect(blockedHost('https://10.0.0.1')).toBe(true);
    expect(blockedHost('https://8.8.8.8')).toBe(false);
  });

  it('validates classify labels, wait and ask_user', () => {
    const one = (node: object) => ({ start: 'n', nodes: [{ id: 'n', ...node }] });
    expect(reason(one({ kind: 'classify', input: { text: { ref: 'input.notification_message' } }, labels: ['a'] }))).toMatch(/de 2 a 8/);
    expect(reason(one({ kind: 'classify', input: { text: { ref: 'input.notification_message' } }, labels: ['a', 'default'] }))).toMatch(/reservado/);
    expect(reason(one({ kind: 'wait', seconds: 5, until: '08:00' }))).toMatch(/só um dos dois/);
    expect(reason(one({ kind: 'wait', seconds: 90_000 }))).toMatch(/de 1 a 86400/);
    expect(reason(one({ kind: 'ask_user', question: 'Arquivo?', options: ['Sim'] }))).toMatch(/de 2 a 4/);
  });

  it('uses the same checks for run_tool inside a graph', () => {
    const graph = (input: object) => ({ start: 't', nodes: [{ id: 't', kind: 'run_tool', tool: 'finance.add', input }] });
    expect(reason(graph({ amount: 12.5 }))).toBeNull();
    expect(reason(graph({}))).toMatch(/Falta o parâmetro amount/);
  });

  it('lets ask_agent hand its answer to the next nodes only inside a graph', () => {
    const graph = {
      start: 'ask',
      nodes: [
        { id: 'ask', kind: 'ask_agent', prompt: 'Resuma {input.notification_message}', reply: 'return', next: 'say' },
        { id: 'say', kind: 'notify', text: '{ask.output.text}' },
      ],
    };
    expect(reason(graph)).toBeNull();
    const chain = parseRoutineDraft({ name: 'x', trigger: nubank, actions: [{ kind: 'ask_agent', prompt: 'x', reply: 'return' }] }, ctx);
    expect(chain.ok).toBe(false);
  });
});

describe('chain conversion', () => {
  it('reads a schema 2 routine as a chain graph and back', () => {
    const steps = [{ id: 'f', kind: 'match', input: { text: { ref: 'input.notification_message' } }, contains: 'x', onNoMatch: 'skip' }] as const;
    const actions = [{ kind: 'notify', text: 'a' }, { kind: 'speak', text: 'b', route: 'headset' }] as const;
    const g = chainGraph(steps as never, actions as never);
    expect(g.nodes.map((n) => n.id)).toEqual(['f', 'action_1', 'action_2']);
    expect(g.start).toBe('f');
    expect(g.nodes[2].next).toBeUndefined();
    expect(asChain(g)).toEqual({ steps, actions });
    expect(graphOf({ steps: [...steps] as never, actions: [...actions] as never }).nodes).toHaveLength(3);
  });

  it('does not collapse a graph that branches', () => {
    const r = parse(spend);
    expect(r.ok && asChain(r.draft.graph!)).toBeNull();
  });
});

describe('conditions', () => {
  const v = { 'a.output.value': 250, 'input.sender': 'Ana Clara', 'input.when': '2026-12-10T10:00:00-03:00', 'input.flag': 'sim' };
  const row = (type: string, op: string, field: string, value?: unknown, value2?: unknown) =>
    evalRow({ field: { ref: field }, type, op, value, value2 } as never, v, Date.parse('2026-12-10T20:00:00-03:00'));

  it('compares numbers, with money text and thousands', () => {
    expect(row('number', 'gt', 'a.output.value', 200)).toBe(true);
    expect(row('number', 'lte', 'a.output.value', 'R$ 250,00')).toBe(true);
    expect(row('number', 'between', 'a.output.value', 100, 300)).toBe(true);
    expect(row('number', 'between', 'a.output.value', 300, 100)).toBe(true);
    expect(row('number', 'lt', 'a.output.value', 'abc')).toBeNull();
  });

  it('compares text without case or accents, lists and emptiness', () => {
    expect(row('text', 'contains', 'input.sender', 'ana')).toBe(true);
    expect(row('text', 'equals', 'input.sender', 'ANA CLARA')).toBe(true);
    expect(row('text', 'in_list', 'input.sender', 'bia, ana clara')).toBe(true);
    expect(row('text', 'not_in_list', 'input.sender', 'bia')).toBe(true);
    expect(row('text', 'starts_with', 'input.sender', 'an')).toBe(true);
    expect(row('text', 'not_empty', 'input.sender')).toBe(true);
  });

  it('reads yes/no and dates', () => {
    expect(row('bool', 'is_true', 'input.flag')).toBe(true);
    expect(row('date', 'is_today', 'input.when')).toBe(true);
    expect(row('date', 'before', 'input.when', '2026-12-11')).toBe(true);
  });

  it('is unknown without a value, and combines with E and OU', () => {
    const rows = [
      { field: { ref: 'a.output.value' }, type: 'number', op: 'gt', value: 999 },
      { field: { ref: 'nope.output.x' }, type: 'number', op: 'gt', value: 1 },
    ] as never;
    expect(evalCondition('all', rows, v, 0)).toBe(false);
    expect(evalCondition('any', rows, v, 0)).toBeNull();
    expect(evalCondition('any', [...(rows as []), { field: { ref: 'a.output.value' }, type: 'number', op: 'gt', value: 1 }] as never, v, 0)).toBe(true);
  });

  it('lists operators per type for the editor', () => {
    expect(OPERATORS.bool.map((o) => o.op)).toEqual(['is_true', 'is_false']);
    expect(OPERATORS.number.map((o) => o.op)).toContain('between');
  });
});

/** A fake device: records what ran, answers from scripted tables. */
function fakeEnv(over: Partial<GraphEnv> & { script?: { tool?: string; agent?: string; label?: string; http?: string } } = {}) {
  const log: string[] = [];
  let clock = 1_000_000;
  const vars = new Map<string, string>();
  const env: GraphEnv & { log: string[]; advance(ms: number): void; vars: Map<string, string> } = {
    log,
    vars,
    advance: (ms) => void (clock += ms),
    now: () => clock,
    dry: false,
    async step(step, values): Promise<StepResult> {
      log.push(`step:${step.id}`);
      if (step.kind === 'extract') {
        const text = String(values[(step.input.text as { ref: string }).ref] ?? '');
        const m = text.match(/R\$ ([\d,.]+)/);
        return m ? { outcome: 'pass' as const, outputs: { value: m[1] } } : { outcome: 'skip' as const, reason: 'sem valor' };
      }
      return { outcome: 'pass' as const, outputs: {} };
    },
    async action(action, values) {
      log.push(`action:${action.id}:${action.kind}:${fill((action as { text?: string }).text ?? '', values)}`);
      return { outcome: 'done', detail: 'ok' };
    },
    async tool(tool, args) {
      log.push(`tool:${tool}:${JSON.stringify(args)}`);
      return { ok: true, reply: over.script?.tool ?? 'feito' };
    },
    async agent(prompt, reply) {
      log.push(`agent:${reply}:${prompt}`);
      return { outcome: 'done', text: over.script?.agent ?? 'resposta', detail: 'ok' };
    },
    async classify() {
      return over.script?.label ?? null;
    },
    async http(req) {
      log.push(`http:${req.method}:${req.url}`);
      return { status: 200, body: over.script?.http ?? '{"items":["a","b","c"]}' };
    },
    async getVar(name) {
      return vars.get(name) ?? null;
    },
    async setVar(name, value) {
      vars.set(name, value);
    },
    async seen(key) {
      const had = vars.has(`seen:${key}`);
      vars.set(`seen:${key}`, '1');
      return had;
    },
    async ask(question, options) {
      log.push(`ask:${question}:${options.join('/')}`);
    },
    ...over,
  };
  return env;
}

const g = (nodes: unknown[], start?: string): Graph => ({ start: start ?? (nodes[0] as GraphNode).id, nodes: nodes as GraphNode[] });
const input = { notification_message: 'Compra de R$ 250,00 em PADARIA', notification_title: 'Nubank' };

describe('runGraph', () => {
  it('takes the true branch and runs the action', async () => {
    const parsed = parse(spend);
    if (!parsed.ok || !parsed.draft.graph) throw new Error('bad fixture');
    const env = fakeEnv({ step: async (s, v) => ({ outcome: 'pass', outputs: { value: String(v['input.notification_message']).includes('250') ? 250 : 20 } }) });
    const out = await runGraph(parsed.draft.graph, startState(parsed.draft.graph, input), env);
    expect(out.status).toBe('done');
    expect(env.log).toEqual(['action:warn:notify:Gasto alto: 250']);
    const low = await runGraph(parsed.draft.graph, startState(parsed.draft.graph, { notification_message: 'R$ 20' }), env);
    expect(low.status).toBe('skipped');
  });

  it('ends quietly when a step says skip, with a reason and no action', async () => {
    const graph = g([
      { id: 'a', kind: 'extract', input: { text: { ref: 'input.notification_message' } }, pattern: 'x', onNoMatch: 'skip', next: 'n' },
      { id: 'n', kind: 'notify', text: 'oi' },
    ]);
    const env = fakeEnv();
    const out = await runGraph(graph, startState(graph, { notification_message: 'sem valor' }), env);
    expect(out.status).toBe('skipped');
    expect(env.log).toEqual(['step:a']);
  });

  it('loops over a list from http + json, in order, with the item and its position', async () => {
    const graph = g([
      { id: 'get', kind: 'http', method: 'GET', url: 'https://exemplo.com/x', next: 'list' },
      { id: 'list', kind: 'json', input: { text: { ref: 'get.output.body' } }, path: 'items', as: 'list', next: 'each' },
      { id: 'each', kind: 'foreach', items: { ref: 'list.output.value' }, branches: { each: 'say' }, next: 'end' },
      { id: 'say', kind: 'notify', text: '{each.output.index}/{each.output.count}: {each.output.item}' },
      { id: 'end', kind: 'notify', text: 'fim' },
    ]);
    const env = fakeEnv();
    const out = await runGraph(graph, startState(graph, {}), env);
    expect(out.status).toBe('done');
    expect(env.log.filter((l) => l.startsWith('action'))).toEqual([
      'action:say:notify:1/3: a',
      'action:say:notify:2/3: b',
      'action:say:notify:3/3: c',
      'action:end:notify:fim',
    ]);
  });

  it('caps a loop at max and at the hard limit', async () => {
    const graph = g([
      { id: 'lines', kind: 'split', input: { text: { template: '1\n2\n3\n4\n5' } }, separator: 'lines', next: 'each' },
      { id: 'each', kind: 'foreach', items: { ref: 'lines.output.items' }, max: 2, branches: { each: 'say' } },
      { id: 'say', kind: 'notify', text: '{each.output.item}' },
    ]);
    const env = fakeEnv();
    await runGraph(graph, startState(graph, {}), env);
    expect(env.log).toEqual(['action:say:notify:1', 'action:say:notify:2']);
  });

  it('counts, joins, replaces and does math on the way', async () => {
    const graph = g([
      { id: 'lines', kind: 'split', input: { text: { template: 'a\nb\nc' } }, separator: 'lines', next: 'n' },
      { id: 'n', kind: 'count', items: { ref: 'lines.output.items' }, next: 'm' },
      { id: 'm', kind: 'math', op: 'mul', a: { ref: 'n.output.value' }, b: 2.5, next: 'j' },
      { id: 'j', kind: 'join', items: { ref: 'lines.output.items' }, separator: '+', next: 'r' },
      { id: 'r', kind: 'replace', input: { text: { ref: 'j.output.text' } }, find: '+', with: ' e ', next: 'say' },
      { id: 'say', kind: 'notify', text: '{r.output.text} = {m.output.value}' },
    ]);
    const env = fakeEnv();
    await runGraph(graph, startState(graph, {}), env);
    expect(env.log).toEqual(['action:say:notify:a e b e c = 7.5']);
  });

  it('fails a division by zero and refuses a math node without numbers', async () => {
    const graph = g([{ id: 'm', kind: 'math', op: 'div', a: 1, b: 0 }]);
    const out = await runGraph(graph, startState(graph, {}), fakeEnv());
    expect(out.status === 'failed' && out.detail).toMatch(/zero/);
    expect(reason({ start: 'm', nodes: [{ id: 'm', kind: 'math', op: 'pow', a: 1, b: 2 }] }, clock)).toMatch(/add, sub, mul ou div/);
    expect(parse({ start: 'm', nodes: [{ id: 'm', kind: 'math', op: 'add', a: 1, b: 2 }] }, clock).ok).toBe(true);
  });

  it('suspends on wait and goes on after the time, keeping the values', async () => {
    const graph = g([
      { id: 'f', kind: 'format', template: 'olá {input.notification_title}', next: 'w' },
      { id: 'w', kind: 'wait', seconds: 600, next: 'n' },
      { id: 'n', kind: 'notify', text: '{f.output.text}!' },
    ]);
    const env = fakeEnv();
    const first = await runGraph(graph, startState(graph, input), env);
    expect(first.status).toBe('suspended');
    const saved = JSON.parse(JSON.stringify(first.state)) as RunState;
    expect(first.status === 'suspended' && first.until).toBe(1_000_000 + 600_000);
    env.advance(300_000);
    expect((await runGraph(graph, saved, env)).status).toBe('suspended');
    env.advance(300_000);
    const done = await runGraph(graph, saved, env);
    expect(done.status).toBe('done');
    expect(env.log).toEqual(['action:n:notify:olá Nubank!']);
  });

  it('asks the person once and routes on the answer; no answer is "timeout"', async () => {
    const graph = g([
      { id: 'q', kind: 'ask_user', question: 'Arquivar?', options: ['Sim', 'Não'], timeoutMin: 10, next: 'sw' },
      { id: 'sw', kind: 'switch', value: { ref: 'q.output.answer' }, cases: ['Sim'], branches: { case_0: 'yes', default: 'no' } },
      { id: 'yes', kind: 'notify', text: 'arquivado' },
      { id: 'no', kind: 'notify', text: 'deixei' },
    ]);
    const env = fakeEnv();
    const first = await runGraph(graph, startState(graph, {}), env);
    expect(first.status).toBe('suspended');
    const state = JSON.parse(JSON.stringify(first.state)) as RunState;
    // Woken before the answer: asks nothing again, goes back to sleep.
    expect((await runGraph(graph, state, env)).status).toBe('suspended');
    expect(env.log.filter((l) => l.startsWith('ask'))).toEqual(['ask:Arquivar?:Sim/Não']);
    (state.waiting as { answer?: string }).answer = 'sim';
    const yes = await runGraph(graph, JSON.parse(JSON.stringify(state)), env);
    expect(yes.status).toBe('done');
    expect(env.log.at(-1)).toBe('action:yes:notify:arquivado');
    // Nobody answers: the deadline passes.
    const late = JSON.parse(JSON.stringify(first.state)) as RunState;
    env.advance(11 * 60_000);
    await runGraph(graph, late, env);
    expect(env.log.at(-1)).toBe('action:no:notify:deixei');
  });

  it('sends the classified label to its branch and unknown labels to default', async () => {
    const graph = g([
      { id: 'c', kind: 'classify', input: { text: { ref: 'input.notification_message' } }, labels: ['promo', 'pessoal'], branches: { promo: 'p', pessoal: 'q', default: 'd' } },
      { id: 'p', kind: 'notify', text: 'promo' },
      { id: 'q', kind: 'notify', text: 'pessoal' },
      { id: 'd', kind: 'notify', text: 'outro' },
    ]);
    for (const [label, expected] of [['promo', 'promo'], ['pessoal', 'pessoal'], ['??', 'outro']] as const) {
      const env = fakeEnv({ script: { label } });
      await runGraph(graph, startState(graph, input), env);
      expect(env.log).toEqual([expect.stringContaining(`notify:${expected}`)]);
    }
  });

  it('keeps variables across runs and dedups by key', async () => {
    const env = fakeEnv();
    const graph = g([
      { id: 'once', kind: 'once', key: '{input.notification_title}', withinMin: 60, next: 'set' },
      { id: 'set', kind: 'set_var', name: 'last', value: { ref: 'input.notification_message' }, next: 'get' },
      { id: 'get', kind: 'get_var', name: 'last', next: 'n' },
      { id: 'n', kind: 'notify', text: '{get.output.value}' },
    ]);
    expect((await runGraph(graph, startState(graph, input), env)).status).toBe('done');
    expect(env.vars.get('last')).toBe(input.notification_message);
    // The same key inside the window: `once` stops the second run quietly.
    expect((await runGraph(graph, startState(graph, input), env)).status).toBe('skipped');
  });

  it('goes to onError when a node fails, and fails the run otherwise', async () => {
    const withHandler = g([
      { id: 'h', kind: 'http', method: 'GET', url: 'https://exemplo.com', onError: 'oops', next: 'ok' },
      { id: 'ok', kind: 'notify', text: 'ok' },
      { id: 'oops', kind: 'notify', text: 'deu ruim: {h.output.error}' },
    ]);
    const broken = { http: async () => null };
    const env = fakeEnv(broken);
    expect((await runGraph(withHandler, startState(withHandler, {}), env)).status).toBe('done');
    expect(env.log).toEqual(['action:oops:notify:deu ruim: A chamada HTTP falhou.']);
    const bare = g([{ id: 'h', kind: 'http', method: 'GET', url: 'https://exemplo.com' }]);
    const out = await runGraph(bare, startState(bare, {}), fakeEnv(broken));
    expect(out.status).toBe('failed');
    expect(out.status === 'failed' && out.failedAt).toBe('h');
  });

  it('hands the agent answer to the next node and retries from the same node', async () => {
    const graph = g([
      { id: 'ask', kind: 'ask_agent', prompt: 'Resuma: {input.notification_message}', reply: 'return', next: 'say' },
      { id: 'say', kind: 'speak', text: '{ask.output.text}', route: 'headset' },
    ]);
    const env = fakeEnv({ script: { agent: 'Compra na padaria' } });
    expect((await runGraph(graph, startState(graph, input), env)).status).toBe('done');
    expect(env.log[1]).toBe('action:say:speak:Compra na padaria');
    let tries = 0;
    const flaky = fakeEnv({
      agent: async () => (tries++ === 0 ? { outcome: 'retry', text: '', detail: 'Sem rede' } : { outcome: 'done', text: 'ok', detail: 'ok' }),
    });
    const first = await runGraph(graph, startState(graph, input), flaky);
    expect(first.status).toBe('retry');
    expect(first.state.cursor).toBe('ask');
    expect((await runGraph(graph, first.state, flaky)).status).toBe('done');
  });

  it('stops runaway graphs', async () => {
    const graph = g([
      { id: 'lines', kind: 'split', input: { text: { template: Array.from({ length: 50 }, (_, i) => i).join('\n') } }, separator: 'lines', next: 'a' },
      { id: 'a', kind: 'foreach', items: { ref: 'lines.output.items' }, max: 50, branches: { each: 'b' } },
      { id: 'b', kind: 'foreach', items: { ref: 'lines.output.items' }, max: 50, branches: { each: 'n' } },
      { id: 'n', kind: 'notify', text: 'x' },
    ]);
    const out = await runGraph(graph, startState(graph, {}), fakeEnv());
    expect(out.status).toBe('failed');
    expect(out.status === 'failed' && out.detail).toMatch(/limite de passos/);
  });
});

describe('dryRun', () => {
  it('follows known conditions and forks on unknown ones', async () => {
    const graph = g([
      { id: 'q', kind: 'run_tool', tool: 'finance.add', input: { amount: 1 }, next: 'c' },
      { id: 'c', kind: 'condition', mode: 'all', rows: [{ field: { ref: 'q.output.text' }, type: 'text', op: 'contains', value: 'x' }], branches: { true: 'a', false: 'b' } },
      { id: 'a', kind: 'notify', text: 'A' },
      { id: 'b', kind: 'notify', text: 'B' },
    ]);
    const env = fakeEnv({ dry: true });
    const paths = await dryRun(graph, {}, env);
    expect(paths.map((p) => p.trace.map((t) => t.id).join('>'))).toEqual(['q>c>a', 'q>c>b']);
  });
});

describe('helpers', () => {
  it('picks JSON paths', () => {
    expect(pick('{"a":{"b":[{"c":7}]}}', 'a.b[0].c')).toBe(7);
    expect(pick('{"a":[1,2]}', 'a')).toEqual([1, 2]);
    expect(pick('nao json', 'a')).toBeUndefined();
  });

  it('finds the next clock time, today or tomorrow', () => {
    const now = new Date(2026, 11, 10, 9, 0).getTime();
    expect(new Date(nextClock('18:30', now)).getDate()).toBe(10);
    expect(new Date(nextClock('08:00', now)).getDate()).toBe(11);
  });

  it('fills placeholders and leaves unknown ones as typed', () => {
    expect(fill('a {x.output.y} {nope.output.z}', { 'x.output.y': 3 })).toBe('a 3 {nope.output.z}');
  });
});
