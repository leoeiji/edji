import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import {
  cacheOptions,
  CHAT_INSTRUCTIONS,
  INSTRUCTIONS,
  INTERRUPTED_TOOL,
  MESSAGES,
  describeError,
  OLD_TOOL_OUTPUT_MAX,
  shortToolOutput,
  runAgent,
  toModelMessages,
  type ChatMessage,
  type ToolEvent,
} from '../agent';
import { nowLine } from '@/core/dates';
import type { HookDispatcher, HookOrigin, ObserverEvent } from '../hooks';

type Part = Parameters<typeof simulateReadableStream>[0]['chunks'][number];

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function textModel(deltas: string[]) {
  const chunks = [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't' },
    ...deltas.map((delta) => ({ type: 'text-delta', id: 't', delta })),
    { type: 'text-end', id: 't' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
  ] as Part[];
  return new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks }) as never }) });
}

function failingModel(error: unknown) {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
  });
}

const settings = { connections: { openrouterKey: 'sk-or-test', chatgpt: false, localUrl: null, localKey: null }, model: 'autor/modelo' };
const ask = (content: string): ChatMessage[] => [{ role: 'user', content }];

describe('runAgent', () => {
  it('streams the reply so far, in order, and returns the whole text', async () => {
    const model = textModel(['O biológico ', 'usa leveduras', ' vivas.']);
    const seen: string[] = [];
    const result = await runAgent({
      messages: ask('qual a diferença entre fermento químico e biológico?'),
      settings,
      createModel: () => model,
      onText: (t) => seen.push(t),
    });
    expect(seen).toEqual(['O biológico ', 'O biológico usa leveduras', 'O biológico usa leveduras vivas.']);
    expect(result).toEqual({ status: 'done', reply: 'O biológico usa leveduras vivas.' });
  });

  it('tells a conversation the time on its newest message, keeping the system prompt cacheable', async () => {
    const model = textModel(['Oi.', 'Oi de novo.']);
    const before = new Date(2026, 11, 1, 23, 59).getTime();
    const after = new Date(2026, 11, 2, 0, 1).getTime();
    const history: ChatMessage[] = [
      { role: 'user', content: 'oi' },
      { role: 'assistant', content: 'Oi.' },
      { role: 'user', content: 'que dia é hoje?' },
    ];
    await runAgent({ messages: ask('oi'), settings, createModel: () => model, now: () => before });
    await runAgent({ messages: history, settings, createModel: () => model, now: () => after, origin: { source: 'voice', voiceSessionId: 's1' } });
    const prompt = (i: number) => model.doStreamCalls[i].prompt;
    const text = (m: (typeof model.doStreamCalls)[number]['prompt'][number]) => (m.content as { text: string }[]).map((p) => p.text).join('\n');
    // Byte-identical system prompts across turns: the provider's prefix cache survives the clock.
    expect(prompt(0)[0]).toEqual({ role: 'system', content: INSTRUCTIONS });
    expect(prompt(1)[0]).toEqual(prompt(0)[0]);
    expect(text(prompt(0)[1])).toBe(`${nowLine(before)}\n\noi`);
    // Earlier messages go out as they were; only the newest carries the line.
    expect(text(prompt(1)[1])).toBe('oi');
    expect(text(prompt(1)[3])).toContain('quarta-feira, 02/12/2026, 00:01');
    expect(history[2].content).toBe('que dia é hoje?');
  });

  it('ends the instructions of a routine with the "agora" line: there is no history to cache', async () => {
    const model = textModel(['Feito.']);
    const at = new Date(2026, 11, 1, 23, 59).getTime();
    await runAgent({ messages: ask('anota'), settings, createModel: () => model, now: () => at, instructions: 'Base.', origin: { source: 'routine', routineRunId: 1 } });
    expect(model.doStreamCalls[0].prompt[0]).toEqual({ role: 'system', content: `Base.\n\n${nowLine(at)}` });
  });

  it('sends the instructions and the earlier turns of the session', async () => {
    const model = textModel(['O biológico.']);
    const messages: ChatMessage[] = [
      { role: 'user', content: 'qual a diferença entre fermento químico e biológico?' },
      { role: 'assistant', content: 'O biológico usa leveduras vivas.' },
      { role: 'user', content: 'e pra pão de forma qual eu uso?' },
    ];
    const at = new Date(2026, 11, 1, 14, 32).getTime();
    await runAgent({ messages, settings, createModel: () => model, now: () => at });

    const prompt = model.doStreamCalls[0].prompt;
    expect(prompt[0]).toEqual({ role: 'system', content: INSTRUCTIONS });
    const turns = prompt.slice(1).map((m) => ({
      role: m.role,
      content: (m.content as { type: string; text: string }[]).map((p) => p.text).join(''),
    }));
    expect(turns).toEqual([...messages.slice(0, 2), { role: 'user', content: `${nowLine(at)}\n\ne pra pão de forma qual eu uso?` }]);
  });

  it('calls a plugin tool and then answers with what it returned', async () => {
    const steps: Part[][] = [
      [
        { type: 'stream-start', warnings: [] },
        { type: 'tool-call', toolCallId: 'c1', toolName: 'routines__set_enabled', input: '{"id":"r1","enabled":false}' },
        { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
      ] as Part[],
      [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', delta: 'Desativei a rotina do carro.' },
        { type: 'text-end', id: 't' },
        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
      ] as Part[],
    ];
    let step = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => ({ stream: simulateReadableStream({ chunks: steps[step++] }) as never }),
    });
    const execute = jest.fn(async () => ({ ok: true, reply: 'Rotina "Spotify no carro" desativada.' }));
    const result = await runAgent({
      messages: ask('desativa a rotina do carro'),
      settings,
      createModel: () => model,
      tools: [
        {
          name: 'routines.set_enabled',
          description: 'Ativa ou desativa uma rotina.',
          parameters: { type: 'object', properties: { id: { type: 'string' }, enabled: { type: 'boolean' } }, required: ['id', 'enabled'] },
          execute,
        },
      ],
    });

    expect(execute).toHaveBeenCalledWith({ id: 'r1', enabled: false }, { callId: 'c1', origin: { source: 'chat' } });
    expect(result).toEqual({ status: 'done', reply: 'Desativei a rotina do carro.' });
    expect(model.doStreamCalls[0].tools?.map((t) => t.name)).toEqual(['routines__set_enabled']);
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('Rotina \\"Spotify no carro\\" desativada.');
  });

  it('offers no tools when none are given', async () => {
    const model = textModel(['Oi.']);
    await runAgent({ messages: ask('oi'), settings, createModel: () => model, tools: [] });
    expect(model.doStreamCalls[0].tools).toBeUndefined();
  });

  it('passes the connections and the model name to the provider', async () => {
    const createModel = jest.fn(() => textModel(['Oi.']));
    await runAgent({ messages: ask('oi'), settings, createModel });
    expect(createModel).toHaveBeenCalledWith(expect.objectContaining({ openrouterKey: 'sk-or-test' }), 'autor/modelo');
  });

  it('never builds a model without a key or a model id', async () => {
    const createModel = jest.fn(() => textModel(['nunca']));
    expect(await runAgent({ messages: ask('oi'), settings: { connections: { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null }, model: 'a/b' }, createModel })).toEqual({
      status: 'setup',
      reply: MESSAGES.noProvider,
    });
    expect(await runAgent({ messages: ask('oi'), settings: { connections: { openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null }, model: null }, createModel })).toEqual({
      status: 'setup',
      reply: MESSAGES.noModel,
    });
    // A ChatGPT model with only OpenRouter connected: nothing leaves the device.
    expect(
      await runAgent({ messages: ask('oi'), settings: { connections: { openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null }, model: 'chatgpt:gpt-a' }, createModel }),
    ).toEqual({ status: 'setup', reply: MESSAGES.providerOff });
    expect(createModel).not.toHaveBeenCalled();
  });

  it('reports an empty answer instead of showing nothing', async () => {
    const result = await runAgent({ messages: ask('oi'), settings, createModel: () => textModel(['  ']) });
    expect(result).toEqual({ status: 'failed', reply: MESSAGES.empty });
  });

  it('stops and reports cancelled when the session closes mid-reply', async () => {
    const controller = new AbortController();
    const model = textModel(['Primeira parte. ', 'Segunda parte.', ' Terceira.']);
    const result = await runAgent({
      messages: ask('me explica com calma'),
      settings,
      createModel: () => model,
      signal: controller.signal,
      onText: () => controller.abort(),
    });
    expect(result.status).toBe('cancelled');
  });

  it('turns provider errors into short messages', async () => {
    const error = new APICallError({ message: 'unauthorized', url: 'u', requestBodyValues: {}, statusCode: 401, isRetryable: false });
    const result = await runAgent({ messages: ask('oi'), settings, createModel: () => failingModel(error) });
    expect(result).toEqual({ status: 'setup', reply: MESSAGES.badKey });
  });
});

describe('describeError', () => {
  const api = (statusCode: number) =>
    new APICallError({ message: statusCode === 404 ? 'The model `gpt-x` does not exist' : 'x', url: 'u', requestBodyValues: {}, statusCode, isRetryable: false });

  it.each([
    [401, 'setup', MESSAGES.badKey],
    [402, 'failed', MESSAGES.noCredits],
    [404, 'setup', MESSAGES.unknownModel],
    [429, 'failed', MESSAGES.rateLimited],
    [500, 'failed', MESSAGES.failed],
  ])('HTTP %i → %s', (code, status, reply) => {
    expect(describeError(api(code))).toEqual({ status, reply });
  });

  it('does not call a 404 about a missing item an unknown model', () => {
    const e = new APICallError({ message: "Item with id 'rs_1' not found.", url: 'u', requestBodyValues: {}, statusCode: 404, isRetryable: false });
    expect(describeError(e)).toEqual({ status: 'failed', reply: MESSAGES.failed });
  });

  it('looks inside retry wrappers', () => {
    expect(describeError({ lastError: api(404) })).toEqual({ status: 'setup', reply: MESSAGES.unknownModel });
  });

  it('recognizes a missing connection', () => {
    expect(describeError(new TypeError('Network request failed'))).toEqual({ status: 'failed', reply: MESSAGES.offline });
  });

  it('never puts the key in the message', () => {
    const error = new Error('bad key sk-or-test');
    expect(describeError(error).reply).not.toContain('sk-or');
  });
});

/** A model that calls `finance__add` once, then answers. */
function toolThenTextModel(reply: string) {
  const steps = [
    [
      { type: 'stream-start', warnings: [] },
      { type: 'tool-call', toolCallId: 'c1', toolName: 'finance__add', input: '{"amount":38,"description":"Padaria"}' },
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
    ] as Part[],
    [
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: reply },
      { type: 'text-end', id: 't' },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
    ] as Part[],
  ];
  let step = 0;
  return new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: steps[step++] }) as never }) });
}

const addTool = (execute: () => Promise<{ ok: boolean; reply: string }>) => ({
  name: 'finance.add',
  description: 'Registra um gasto.',
  parameters: { type: 'object' as const, properties: { amount: { type: 'number' as const }, description: { type: 'string' as const } } },
  execute,
});

describe('tool events', () => {
  it('reports each call as running, then done, with the plugin name and the input', async () => {
    const events: ToolEvent[] = [];
    await runAgent({
      messages: ask('registra 38 reais de padaria'),
      settings,
      createModel: () => toolThenTextModel('Anotado.'),
      tools: [addTool(async () => ({ ok: true, reply: 'Anotado: R$ 38,00, Padaria.' }))],
      onToolEvent: (e) => events.push(e),
    });
    expect(events.map((e) => [e.id, e.name, e.state])).toEqual([
      ['c1', 'finance.add', 'running'],
      ['c1', 'finance.add', 'done'],
    ]);
    expect(events[0].input).toEqual({ amount: 38, description: 'Padaria' });
    expect(events[1].output).toBe('Anotado: R$ 38,00, Padaria.');
    expect(events[1].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('marks the call failed when the handler says so or throws, while the model still gets a reply', async () => {
    for (const execute of [
      async () => ({ ok: false, reply: 'Valor inválido.' }),
      async (): Promise<{ ok: boolean; reply: string }> => {
        throw new Error('boom');
      },
    ]) {
      const events: ToolEvent[] = [];
      const result = await runAgent({
        messages: ask('registra padaria'),
        settings,
        createModel: () => toolThenTextModel('Não consegui registrar.'),
        tools: [addTool(execute)],
        onToolEvent: (e) => events.push(e),
      });
      expect(events.at(-1)?.state).toBe('failed');
      expect(result.status).toBe('done');
    }
  });
});

describe('toModelMessages with attachments', () => {
  it('puts the files before the text and turns each kind into the right part', () => {
    const out = toModelMessages([
      {
        role: 'user',
        content: 'lança esses gastos',
        attachments: [
          { type: 'image', name: 'cupom.jpg', mime: 'image/jpeg', data: 'AAA' },
          { type: 'pdf', name: 'fatura.pdf', mime: 'application/pdf', data: 'BBB' },
          { type: 'text', name: 'gastos.csv', text: 'padaria,38' },
          { type: 'omitted', name: 'antigo.png' },
        ],
      },
    ]);
    expect(out).toEqual([
      {
        role: 'user',
        content: [
          { type: 'file', data: 'AAA', mediaType: 'image/jpeg' },
          { type: 'file', data: 'BBB', mediaType: 'application/pdf', filename: 'fatura.pdf' },
          { type: 'text', text: '[Arquivo: gastos.csv]\npadaria,38' },
          { type: 'text', text: '[Anexo enviado antes: antigo.png]' },
          { type: 'text', text: 'lança esses gastos' },
        ],
      },
    ]);
  });

  it('sends only the files when the message has no text', () => {
    const out = toModelMessages([{ role: 'user', content: '', attachments: [{ type: 'image', name: 'a.jpg', mime: 'image/jpeg', data: 'AAA' }] }]);
    expect(out).toEqual([{ role: 'user', content: [{ type: 'file', data: 'AAA', mediaType: 'image/jpeg' }] }]);
  });
});

describe('toModelMessages', () => {
  it('replays a turn with tools as call and result pairs, step by step', () => {
    const history: ChatMessage[] = [
      { role: 'user', content: 'registra 38 de padaria' },
      {
        role: 'assistant',
        content: 'Vou registrar. Anotado.',
        parts: [
          { type: 'text', text: 'Vou registrar.' },
          { type: 'tool', id: 'c1', name: 'finance.add', input: { amount: 38 }, state: 'done', output: 'Anotado.' },
          { type: 'text', text: 'Anotado.' },
        ],
      },
    ];
    expect(toModelMessages(history)).toEqual([
      { role: 'user', content: 'registra 38 de padaria' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Vou registrar.' },
          { type: 'tool-call', toolCallId: 'c1', toolName: 'finance__add', input: { amount: 38 } },
        ],
      },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'finance__add', output: { type: 'text', value: 'Anotado.' } }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Anotado.' }] },
    ]);
  });

  it('gives a cut-off call a result, so the pair stays complete', () => {
    const out = toModelMessages([
      { role: 'user', content: 'apaga o último gasto' },
      { role: 'assistant', content: '', parts: [{ type: 'tool', id: 'c9', name: 'finance.delete', input: {}, state: 'running' }] },
    ]);
    expect(JSON.stringify(out)).toContain(INTERRUPTED_TOOL);
  });

  it('sends only the text when no tools are on offer', () => {
    const out = toModelMessages(
      [
        { role: 'user', content: 'registra 38' },
        {
          role: 'assistant',
          content: 'Anotado.',
          parts: [
            { type: 'tool', id: 'c1', name: 'finance.add', input: {}, state: 'done', output: 'ok' },
            { type: 'text', text: 'Anotado.' },
          ],
        },
      ],
      { withTools: false },
    );
    expect(out).toEqual([
      { role: 'user', content: 'registra 38' },
      { role: 'assistant', content: 'Anotado.' },
    ]);
  });

  it('keeps plain turns as text', () => {
    expect(toModelMessages([{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'Oi.' }])).toEqual([
      { role: 'user', content: 'oi' },
      { role: 'assistant', content: 'Oi.' },
    ]);
  });
});

describe('CHAT_INSTRUCTIONS', () => {
  it('drops the voice-only rules but keeps the tone', () => {
    expect(CHAT_INSTRUCTIONS).not.toContain('reconhecimento de voz');
    expect(INSTRUCTIONS).toContain('reconhecimento de voz');
    expect(CHAT_INSTRUCTIONS).toContain('português do Brasil');
  });
});

/** A dispatcher that records what the agent sends it. */
function recordingHooks(addInstructions = '', context: string[] = []) {
  const emitted: ObserverEvent[] = [];
  const hooks: HookDispatcher = {
    turnStart: jest.fn(async (e) => ({ instructions: addInstructions ? `${e.instructions}\n\n${addInstructions}` : e.instructions, context })),
    toolBefore: jest.fn(async (e) => ({ input: e.input })),
    emit: (o) => void emitted.push(o),
    flush: async () => {},
  };
  return { hooks, emitted };
}

describe('hooks', () => {
  const origin: HookOrigin = { source: 'routine', routineRunId: 7 };

  it('sends the instructions turn.start returns and reports the turn and its steps with the origin', async () => {
    const { hooks, emitted } = recordingHooks('Responda como pirata.');
    const model = textModel(['Arr, anotado.']);
    await runAgent({ messages: ask('anota pão'), settings, createModel: () => model, instructions: 'Base.', hooks, origin, now: () => 0 });

    expect(hooks.turnStart).toHaveBeenCalledWith({ origin, model: 'autor/modelo', instructions: 'Base.', messages: ask('anota pão'), tools: [] });
    expect(model.doStreamCalls[0].prompt[0]).toEqual({ role: 'system', content: `Base.\n\nResponda como pirata.\n\n${nowLine(0)}` });
    expect(emitted.map((o) => o.name)).toEqual(['step.end', 'turn.end']);
    expect(emitted[1].event).toEqual(expect.objectContaining({ origin, status: 'done', reply: 'Arr, anotado.', model: 'autor/modelo' }));
  });

  it('puts the context lines after the clock on the newest message of a conversation, never in the instructions', async () => {
    const { hooks } = recordingHooks('', ['Contexto: no Wi-Fi Casa.']);
    const model = textModel(['Oi.']);
    const messages: ChatMessage[] = [
      { role: 'user', content: 'oi' },
      { role: 'assistant', content: 'Oi.' },
      { role: 'user', content: 'onde estou?' },
    ];
    await runAgent({ messages, settings, createModel: () => model, instructions: 'Base.', hooks, origin: { source: 'chat', conversationId: 1 }, now: () => 0 });
    const prompt = model.doStreamCalls[0].prompt;
    const text = (m: (typeof prompt)[number]) => (m.content as { text: string }[]).map((p) => p.text).join('\n');
    expect(prompt[0]).toEqual({ role: 'system', content: 'Base.' });
    expect(text(prompt[1])).toBe('oi');
    expect(text(prompt[3])).toBe(`${nowLine(0)}\nContexto: no Wi-Fi Casa.\n\nonde estou?`);
    expect(messages[2].content).toBe('onde estou?');
  });

  it('ends the instructions of a routine with the context lines after the clock', async () => {
    const { hooks } = recordingHooks('', ['Contexto: no Wi-Fi Casa.']);
    const model = textModel(['Feito.']);
    await runAgent({ messages: ask('anota'), settings, createModel: () => model, instructions: 'Base.', hooks, origin, now: () => 0 });
    expect(model.doStreamCalls[0].prompt[0]).toEqual({ role: 'system', content: `Base.\n\n${nowLine(0)}\nContexto: no Wi-Fi Casa.` });
  });

  it('reports a failed turn to turn.end', async () => {
    const { hooks, emitted } = recordingHooks();
    await runAgent({ messages: ask('oi'), settings, createModel: () => failingModel(new Error('x')), hooks, origin });
    expect(emitted.at(-1)).toEqual({ name: 'turn.end', event: expect.objectContaining({ status: 'failed', reply: MESSAGES.failed }) });
  });

  it('tells turn.end which tools ran and keeps the turn out of memory when one of them asks', async () => {
    const { hooks, emitted } = recordingHooks();
    const execute = jest.fn(async () => ({ ok: true, reply: 'Anotado.' }));
    const run = (keepOutOfMemory: boolean) =>
      runAgent({
        messages: ask('almocei arroz e feijão'),
        settings,
        createModel: () => toolThenTextModel('Anotado.'),
        tools: [{ ...addTool(execute), keepOutOfMemory }],
        hooks,
        origin,
      });
    await run(true);
    expect(emitted.at(-1)).toEqual({ name: 'turn.end', event: expect.objectContaining({ tools: ['finance.add'], keepOutOfMemory: true }) });
    await run(false);
    const last = emitted.at(-1)!.event as { tools: string[]; keepOutOfMemory?: boolean };
    expect(last.tools).toEqual(['finance.add']);
    expect(last.keepOutOfMemory).toBeUndefined();
  });

  it('gives each tool call its id and the turn origin, for the tool hooks', async () => {
    const execute = jest.fn(async () => ({ ok: true, reply: 'Anotado.' }));
    await runAgent({
      messages: ask('registra 38 reais de padaria'),
      settings,
      createModel: () => toolThenTextModel('Anotado.'),
      tools: [addTool(execute)],
      origin,
    });
    expect(execute).toHaveBeenCalledWith({ amount: 38, description: 'Padaria' }, { callId: 'c1', origin });
  });

  it('stops waiting for a turn.start handler when the turn is cancelled, and never calls the model', async () => {
    const { hooks, emitted } = recordingHooks();
    hooks.turnStart = jest.fn(() => new Promise<never>(() => {})); // a handler that never ends
    const controller = new AbortController();
    const model = textModel(['nunca']);
    const pending = runAgent({ messages: ask('oi'), settings, createModel: () => model, hooks, signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ status: 'cancelled', reply: '' });
    expect(model.doStreamCalls).toHaveLength(0);
    expect(emitted.at(-1)).toEqual({ name: 'turn.end', event: expect.objectContaining({ status: 'cancelled' }) });
  });

  it('fires no hook without a key or a model: nothing leaves the device', async () => {
    const { hooks, emitted } = recordingHooks();
    await runAgent({ messages: ask('oi'), settings: { connections: { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null }, model: 'a/b' }, createModel: () => textModel(['x']), hooks });
    expect(hooks.turnStart).not.toHaveBeenCalled();
    expect(emitted).toEqual([]);
  });
});

describe('cacheOptions', () => {
  it('pins OpenRouter to one upstream per conversation and turns on Anthropic caching only for Anthropic models', () => {
    expect(cacheOptions('anthropic/claude-sonnet-5-5', { conversationId: 7 })).toEqual({
      openrouter: { session_id: 'edji-c7', cache_control: { type: 'ephemeral' } },
    });
    expect(cacheOptions('openai/gpt-5.5', { conversationId: 7 })).toEqual({ openrouter: { session_id: 'edji-c7' } });
    expect(cacheOptions('anthropic/claude-haiku-5-5', {})).toEqual({ openrouter: { cache_control: { type: 'ephemeral' } } });
  });

  it('gives ChatGPT the conversation as its cache key and local servers nothing', () => {
    expect(cacheOptions('chatgpt:gpt-5.5', { conversationId: 3 })).toEqual({ openai: { promptCacheKey: 'edji-c3' } });
    expect(cacheOptions('chatgpt:gpt-5.5', {})).toEqual({});
    expect(cacheOptions('local:llama3.2', { conversationId: 3 })).toEqual({});
  });
});

describe('stamps', () => {
  it('send an earlier message with the lines it first went with, and stamp only a message that has none', () => {
    const sent = toModelMessages([
      { role: 'user', content: 'oi', stamp: 'Agora: ontem' },
      { role: 'assistant', content: 'Oi.' },
      { role: 'user', content: 'e hoje?' },
    ]);
    expect(sent[0]).toEqual({ role: 'user', content: 'Agora: ontem\n\noi' });
    expect(sent[2]).toEqual({ role: 'user', content: 'e hoje?' });
  });
});

describe('tools that wait for a skill', () => {
  const step = (body: Part[], reason: 'stop' | 'tool-calls') =>
    [{ type: 'stream-start', warnings: [] }, ...body, { type: 'finish', finishReason: { unified: reason, raw: reason }, usage }] as Part[];
  const scripted = (steps: Part[][]) => {
    let i = 0;
    return new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: steps[i++] }) as never }) });
  };
  const params = { type: 'object' as const, properties: { id: { type: 'string' as const } } };
  const tools = [
    { name: 'skills.load', description: 'Lê uma skill.', parameters: params, execute: async () => ({ ok: true, reply: 'Passo a passo...' }) },
    { name: 'routines.create', description: 'Cria.', parameters: params, afterSkills: ['routines.create_routine'], execute: async () => ({ ok: true, reply: 'Criada.' }) },
    { name: 'finance.add', description: 'Gasto.', parameters: params, execute: async () => ({ ok: true, reply: 'Ok.' }) },
  ];
  const names = (model: MockLanguageModelV4, i: number) => (model.doStreamCalls[i].tools ?? []).map((t) => t.name).sort();

  it('are left out until the skill is read, then offered in the same turn', async () => {
    const model = scripted([
      step([{ type: 'tool-call', toolCallId: 's1', toolName: 'skills__load', input: '{"id":"routines.create_routine"}' }], 'tool-calls'),
      step([{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Pronto.' }, { type: 'text-end', id: 't' }], 'stop'),
    ]);
    const sent: (number | undefined)[] = [];
    await runAgent({ messages: ask('cria uma rotina'), settings, createModel: () => model, tools, onStep: (m) => sent.push(m.composition?.toolsActive) });
    expect(names(model, 0)).toEqual(['finance__add', 'skills__load']);
    // The usage metrics count only the tools on offer in each step (ADR 0028).
    expect(sent).toEqual([2, 3]);
    expect(names(model, 1)).toEqual(['finance__add', 'routines__create', 'skills__load']);
  });

  it('stay offered when the skill was read in an earlier turn', async () => {
    const model = textModel(['Ok.']);
    const history: ChatMessage[] = [
      { role: 'user', content: 'cria uma rotina' },
      { role: 'assistant', content: 'Qual app?', parts: [{ type: 'tool', id: 's1', name: 'skills.load', input: { id: 'routines.create_routine' }, state: 'done', output: '...' }, { type: 'text', text: 'Qual app?' }] },
      { role: 'user', content: 'o do banco' },
    ];
    await runAgent({ messages: history, settings, createModel: () => model, tools });
    expect(names(model, 0)).toEqual(['finance__add', 'routines__create', 'skills__load']);
  });

  it('are always offered where skills are not (routines)', async () => {
    const model = textModel(['Ok.']);
    await runAgent({ messages: ask('x'), settings, createModel: () => model, tools: tools.slice(1) });
    expect(names(model, 0)).toEqual(['finance__add', 'routines__create']);
  });
});
