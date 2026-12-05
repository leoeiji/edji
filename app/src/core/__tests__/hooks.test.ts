import { INTERRUPTED_TOOL } from '@/agent/agent';
import { NO_HOOKS, type HookOrigin, type ToolAfterEvent } from '@/agent/hooks';
import { createDispatcher, VETO_REPLY, withHooks, type HookEntry } from '../hooks';
import type { PluginContext, PluginHooks, Tool } from '../plugin';

const ctx = { db: {}, notifyChanged: () => {}, enabledTools: async () => [] } as unknown as PluginContext;
const entry = (pluginId: string, hooks: PluginHooks): HookEntry => ({ pluginId, hooks, ctx });
const origin: HookOrigin = { source: 'chat', conversationId: 3, messageId: 9 };
const call = { callId: 'c1', origin };
const turnStart = { origin, model: 'autor/modelo', instructions: 'Base.', messages: [{ role: 'user' as const, content: 'oi' }], tools: [] };

const addTool = (run: Tool['run']): Tool => ({
  name: 'finance.add',
  label: 'Registrar gasto',
  description: 'Registra um gasto.',
  parameters: { type: 'object', properties: {} },
  run,
});

describe('createDispatcher', () => {
  it('is NO_HOOKS when no enabled plugin has hooks', () => {
    expect(createDispatcher([entry('finance', {})], jest.fn())).toBe(NO_HOOKS);
  });

  it('adds the instructions of each turn.start handler, in plugin order, each seeing the earlier ones', async () => {
    const seen: string[] = [];
    const hooks = createDispatcher(
      [
        entry('a', { 'turn.start': () => ({ addInstructions: 'Fale como pirata.' }) }),
        entry('b', { 'turn.start': (e) => void seen.push(e.instructions) }),
        entry('c', { 'turn.start': async () => ({ addInstructions: '  Seja breve.  ' }) }),
      ],
      jest.fn(),
    );
    expect((await hooks.turnStart(turnStart)).instructions).toBe('Base.\n\nFale como pirata.\n\nSeja breve.');
    expect(seen).toEqual(['Base.\n\nFale como pirata.']);
  });

  it('collects the context lines of turn.start handlers in plugin order, apart from the instructions', async () => {
    const hooks = createDispatcher(
      [
        entry('a', { 'turn.start': () => ({ addContext: ' Contexto: no carro. ' }) }),
        entry('b', { 'turn.start': () => ({ addInstructions: 'Seja breve.', addContext: 'Agenda: nada hoje.' }) }),
        entry('c', { 'turn.start': () => ({ addContext: '  ' }) }),
      ],
      jest.fn(),
    );
    expect(await hooks.turnStart(turnStart)).toEqual({ instructions: 'Base.\n\nSeja breve.', context: ['Contexto: no carro.', 'Agenda: nada hoje.'] });
  });

  it('passes the changed input down the chain and stops at the first veto', async () => {
    const third = jest.fn();
    const hooks = createDispatcher(
      [
        entry('a', { 'tool.before': (e) => ({ input: { ...e.input, amount: 40 } }) }),
        entry('b', { 'tool.before': (e) => (e.input.amount === 40 ? { veto: 'Limite de gasto.' } : undefined) }),
        entry('c', { 'tool.before': third }),
      ],
      jest.fn(),
    );
    expect(await hooks.toolBefore({ ...call, name: 'finance.add', input: { amount: 38 } })).toEqual({ veto: 'Limite de gasto.' });
    expect(third).not.toHaveBeenCalled();
  });

  it('gives an empty veto the default reply', async () => {
    const hooks = createDispatcher([entry('a', { 'tool.before': () => ({ veto: ' ' }) })], jest.fn());
    expect(await hooks.toolBefore({ ...call, name: 'finance.add', input: {} })).toEqual({ veto: VETO_REPLY });
  });

  it('logs and skips a handler that throws, without its message', async () => {
    const log = jest.fn();
    const hooks = createDispatcher(
      [
        entry('a', {
          'turn.start': () => {
            throw new Error('segredo da conversa');
          },
        }),
        entry('b', { 'turn.start': () => ({ addInstructions: 'Extra.' }) }),
      ],
      log,
    );
    expect(await hooks.turnStart(turnStart)).toEqual({ instructions: 'Base.\n\nExtra.', context: [] });
    expect(log).toHaveBeenCalledWith('hook: a falhou em turn.start');
    expect(JSON.stringify(log.mock.calls)).not.toContain('segredo');
  });

  it('runs observers in order, after the caller moves on, until flushed', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const hooks = createDispatcher(
      [
        entry('a', {
          'turn.end': async (e) => {
            await gate;
            order.push(`a:${e.status}`);
          },
        }),
        entry('b', { 'turn.end': (e) => void order.push(`b:${e.status}`), 'step.end': () => void order.push('b:step') }),
      ],
      jest.fn(),
    );
    hooks.emit({ name: 'turn.end', event: { origin, model: 'm', status: 'done', reply: 'Oi.', durationMs: 5 } });
    hooks.emit({ name: 'step.end', event: { origin, metrics: {} as never } });
    expect(order).toEqual([]); // emit never waits for a handler
    release();
    await hooks.flush();
    expect(order).toEqual(['a:done', 'b:done', 'b:step']);
  });
});

describe('withHooks', () => {
  it('returns the tool itself when there are no hooks', () => {
    const tool = addTool(async () => ({ ok: true, reply: 'Anotado.' }));
    expect(withHooks(tool, NO_HOOKS)).toBe(tool);
  });

  it('runs the handler with the changed input and reports the result to tool.after', async () => {
    const after: ToolAfterEvent[] = [];
    const hooks = createDispatcher(
      [entry('audit', { 'tool.before': () => ({ input: { amount: 40 } }), 'tool.after': (e) => void after.push(e) })],
      jest.fn(),
    );
    const run = jest.fn(async () => ({ ok: true, reply: 'Anotado: R$ 40,00.' }));
    const result = await withHooks(addTool(run), hooks).run({ amount: 38 }, ctx, call);
    await hooks.flush();

    expect(run).toHaveBeenCalledWith({ amount: 40 }, ctx, call);
    expect(result).toEqual({ ok: true, reply: 'Anotado: R$ 40,00.' });
    expect(after).toEqual([
      expect.objectContaining({ callId: 'c1', origin, name: 'finance.add', input: { amount: 40 }, ok: true, reply: 'Anotado: R$ 40,00.', vetoed: false }),
    ]);
  });

  it('never runs a vetoed tool and answers with the veto', async () => {
    const after: ToolAfterEvent[] = [];
    const hooks = createDispatcher(
      [entry('guard', { 'tool.before': () => ({ veto: 'Hoje não.' }), 'tool.after': (e) => void after.push(e) })],
      jest.fn(),
    );
    const run = jest.fn(async () => ({ ok: true, reply: 'Anotado.' }));
    expect(await withHooks(addTool(run), hooks).run({ amount: 38 }, ctx, call)).toEqual({ ok: false, reply: 'Hoje não.' });
    await hooks.flush();
    expect(run).not.toHaveBeenCalled();
    expect(after[0]).toEqual(expect.objectContaining({ ok: false, vetoed: true, reply: 'Hoje não.' }));
  });

  it('reports a handler that throws as failed and throws again, so callers keep their message', async () => {
    const after: ToolAfterEvent[] = [];
    const hooks = createDispatcher([entry('audit', { 'tool.after': (e) => void after.push(e) })], jest.fn());
    const tool = withHooks(
      addTool(async () => {
        throw new Error('boom');
      }),
      hooks,
    );
    await expect(tool.run({}, ctx, call)).rejects.toThrow('boom');
    await hooks.flush();
    expect(after[0]).toEqual(expect.objectContaining({ ok: false, vetoed: false }));
  });

  it('gives up on a tool.before handler when the turn is cancelled, without running the tool', async () => {
    const hooks = createDispatcher([entry('slow', { 'tool.before': () => new Promise(() => {}) })], jest.fn());
    const run = jest.fn(async () => ({ ok: true, reply: 'Anotado.' }));
    const controller = new AbortController();
    const pending = withHooks(addTool(run), hooks).run({}, ctx, { ...call, signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, reply: INTERRUPTED_TOOL });
    expect(run).not.toHaveBeenCalled();
  });

  it('skips the hooks when the app calls the tool itself, with no call info', async () => {
    const before = jest.fn();
    const hooks = createDispatcher([entry('audit', { 'tool.before': before })], jest.fn());
    await withHooks(addTool(async () => ({ ok: true, reply: 'Anotado.' })), hooks).run({}, ctx);
    expect(before).not.toHaveBeenCalled();
  });
});
