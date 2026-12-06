import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { nowLine } from '@/core/dates';
import type { HookDispatcher, ObserverEvent } from '../hooks';
import { cleanTitle, fallbackTitle, generateTitle, runLight } from '../light';

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function answering(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    }),
    doStream: async () => ({ stream: simulateReadableStream({ chunks: [] }) as never }),
  });
}

const settings = { connections: { openrouterKey: 'sk-or-test', chatgpt: false, localUrl: null, localKey: null }, lightModel: 'autor/leve' };

describe('runLight', () => {
  it('never builds a model without a key or a light model', async () => {
    const createModel = jest.fn(() => answering('nunca'));
    expect(await runLight({ settings: { connections: { openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null }, lightModel: null }, createModel }, 'i', 'p')).toBeNull();
    expect(await runLight({ settings: { connections: { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null }, lightModel: 'a/b' }, createModel }, 'i', 'p')).toBeNull();
    expect(createModel).not.toHaveBeenCalled();
  });

  it('uses the light model, not the conversation one', async () => {
    const createModel = jest.fn(() => answering('ok'));
    await runLight({ settings, createModel }, 'i', 'p');
    expect(createModel).toHaveBeenCalledWith(expect.objectContaining({ openrouterKey: 'sk-or-test' }), 'autor/leve');
  });

  it('turns a failure into null', async () => {
    const failing = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('offline');
      },
    });
    expect(await runLight({ settings, createModel: () => failing }, 'i', 'p')).toBeNull();
  });
});

describe('generateTitle', () => {
  it('cleans what the model sends back', async () => {
    const title = await generateTitle('quanto gastei com mercado?', 'R$ 842,30.', {
      settings,
      createModel: () => answering('"Gastos com mercado em novembro."'),
    });
    expect(title).toBe('Gastos com mercado em novembro');
  });
});

describe('cleanTitle', () => {
  it('keeps the first line, drops quotes, labels and the final period, and caps the words', () => {
    expect(cleanTitle('Título: “rotina do spotify no carro”.\nOutra linha')).toBe('Rotina do spotify no carro');
    expect(cleanTitle('um dois três quatro cinco seis sete oito')).toBe('Um dois três quatro cinco seis');
    expect(cleanTitle('  "" ')).toBeNull();
  });
});

describe('fallbackTitle', () => {
  it('uses the first words of the request, with an ellipsis when cut', () => {
    expect(fallbackTitle('registra 38 reais de padaria')).toBe('Registra 38 reais de padaria');
    expect(fallbackTitle('quero uma rotina pro spotify quando eu entrar no carro')).toBe('Quero uma rotina pro spotify quando…');
    expect(fallbackTitle('   ')).toBe('Conversa');
  });
});

describe('runLight hooks', () => {
  it('lets turn.start add instructions and reports the call as a title turn', async () => {
    const emitted: ObserverEvent[] = [];
    const hooks: HookDispatcher = {
      turnStart: jest.fn(async (e) => ({ instructions: `${e.instructions}\n\nEm inglês.`, context: [] })),
      toolBefore: async (e) => ({ input: e.input }),
      emit: (o) => void emitted.push(o),
      flush: async () => {},
    };
    const model = answering('Bread recipe');
    expect(await runLight({ settings, createModel: () => model, hooks, now: () => 0 }, 'Dê um título.', 'Pedido: receita de pão')).toBe('Bread recipe');

    expect(hooks.turnStart).toHaveBeenCalledWith(
      expect.objectContaining({ origin: { source: 'title' }, model: 'autor/leve', tools: [], messages: [{ role: 'user', content: 'Pedido: receita de pão' }] }),
    );
    expect(model.doGenerateCalls[0].prompt[0]).toEqual({ role: 'system', content: `Dê um título.\n\nEm inglês.\n\n${nowLine(0)}` });
    expect(emitted.map((o) => o.name)).toEqual(['step.end', 'turn.end']);
    expect(emitted[1].event).toEqual(expect.objectContaining({ status: 'done', reply: 'Bread recipe' }));
  });
});
