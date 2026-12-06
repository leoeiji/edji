import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { SQLiteDatabase } from 'expo-sqlite';
import { LOADED_FILES, MESSAGES } from '@/agent/agent';
import { nowLine } from '@/core/dates';
import { openTestDb } from '@/testing/nodeSqlite';
import { applyMigrations } from '../db';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, createConversation, getConversation, loadMessages } from '../chatStore';
import { KEEP_FULL_TURNS } from '@/agent/attachments';
import { describeAttachments, runPersistedTurn, titleConversation } from '../chatTurn';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

type Part = Parameters<typeof simulateReadableStream>[0]['chunks'][number];
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const text = (id: string, deltas: string[]) =>
  [{ type: 'text-start', id }, ...deltas.map((delta) => ({ type: 'text-delta', id, delta })), { type: 'text-end', id }] as Part[];
const step = (body: Part[], reason: 'stop' | 'tool-calls' = 'stop') =>
  [{ type: 'stream-start', warnings: [] }, ...body, { type: 'finish', finishReason: { unified: reason, raw: reason }, usage }] as Part[];

function scripted(steps: Part[][]) {
  let i = 0;
  return new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: steps[i++] }) as never }) });
}

const settings = { connections: { openrouterKey: 'sk-or-test', chatgpt: false, localUrl: null, localKey: null }, model: 'autor/modelo', lightModel: null };
const addTool = {
  name: 'finance.add',
  description: 'Registra um gasto.',
  parameters: { type: 'object' as const, properties: { amount: { type: 'number' as const } } },
  execute: async () => ({ ok: true, reply: 'Anotado: R$ 38,00.' }),
};

let db: SQLiteDatabase;
beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
});

describe('runPersistedTurn with attachments', () => {
  const b64 = (uri: string) => Buffer.from(uri).toString('base64');
  const reader = { base64: async (uri: string) => b64(uri), text: async (uri: string) => `texto:${uri}` };
  const photo = { kind: 'image' as const, uri: 'file:///a/cupom.jpg', name: 'cupom.jpg', mime: 'image/jpeg', size: 1000 };
  const sheet = { kind: 'file' as const, uri: 'file:///a/gastos.csv', name: 'gastos.csv', mime: 'text/csv', size: 300 };

  it('stores the files before the text and sends the image to the model in full', async () => {
    const c = await createConversation(db, { title: 'Cupom', origin: 'app' });
    const model = scripted([step(text('a', ['Era uma padaria.']))]);
    const result = await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'o que é isso?',
      attachments: [photo, sheet],
      reader,
      settings,
      createModel: () => model,
    });
    expect(result.status).toBe('done');
    const [user] = await loadMessages(db, c.id);
    expect(user.parts).toEqual([
      { type: 'attachment', ...photo },
      { type: 'attachment', ...sheet },
      { type: 'text', text: 'o que é isso?' },
    ]);
    const sent = JSON.stringify(model.doStreamCalls[0].prompt);
    expect(sent).toContain(b64('file:///a/cupom.jpg'));
    expect(sent).toContain('texto:file:///a/gastos.csv');
  });

  /** Runs one plain turn with no files and returns the model, to read what it was sent. */
  async function ask(conversationId: number, userText: string, reply = 'Ok.') {
    const model = scripted([step(text('t', [reply]))]);
    await runPersistedTurn({ db, conversationId, userText, reader, settings, createModel: () => model });
    return model;
  }

  it('keeps an image in full for the next turns, then sends it as a note with a ref; text files always in full', async () => {
    const c = await createConversation(db, { title: 'Cupom', origin: 'app' });
    await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: '',
      attachments: [photo, sheet],
      reader,
      settings,
      createModel: () => scripted([step(text('a', ['Anotei.']))]),
    });
    const [user] = await loadMessages(db, c.id);
    for (let turn = 1; turn <= KEEP_FULL_TURNS; turn++) {
      const sent = JSON.stringify((await ask(c.id, `pergunta ${turn}`)).doStreamCalls[0].prompt);
      expect(sent).toContain(b64('file:///a/cupom.jpg'));
    }
    const later = await ask(c.id, 'e o total?');
    const sent = JSON.stringify(later.doStreamCalls[0].prompt);
    expect(sent).not.toContain(b64('file:///a/cupom.jpg'));
    expect(sent).toContain(`[Anexo enviado antes: cupom.jpg. Para ver de novo, use attachments__read com id \\"${user.id}.0\\".]`);
    expect(sent).toContain('texto:file:///a/gastos.csv');
    expect(JSON.stringify(later.doStreamCalls[0].tools)).toContain('attachments__read');
  });

  it('loads an old image again with attachments.read, for that reply only', async () => {
    const c = await createConversation(db, { title: 'Cupom', origin: 'app' });
    await runPersistedTurn({ db, conversationId: c.id, userText: 'guarda', attachments: [photo], reader, settings, createModel: () => scripted([step(text('a', ['Ok.']))]) });
    const [user] = await loadMessages(db, c.id);
    for (let turn = 0; turn < KEEP_FULL_TURNS; turn++) await ask(c.id, `pergunta ${turn}`);
    const model = scripted([
      step([{ type: 'tool-call', toolCallId: 'r1', toolName: 'attachments__read', input: JSON.stringify({ id: `${user.id}.0` }) }], 'tool-calls'),
      step(text('b', ['Foram R$ 31,90.'])),
    ]);
    const result = await runPersistedTurn({ db, conversationId: c.id, userText: 'quanto deu o cupom?', reader, settings, createModel: () => model });
    expect(result.reply).toBe('Foram R$ 31,90.');
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).not.toContain(b64('file:///a/cupom.jpg'));
    const second = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(second).toContain(b64('file:///a/cupom.jpg'));
    expect(second).toContain(LOADED_FILES);
    // The next turn does not carry it: the loaded file was never stored.
    const after = await ask(c.id, 'valeu');
    expect(JSON.stringify(after.doStreamCalls[0].prompt)).not.toContain(b64('file:///a/cupom.jpg'));
  });

  it('describes an image once with the light model and sends the note once the file is left out', async () => {
    const c = await createConversation(db, { title: 'Cupom', origin: 'app' });
    let userId = 0;
    await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'guarda',
      attachments: [photo],
      reader,
      settings,
      createModel: () => scripted([step(text('a', ['Ok.']))]),
      onStored: (id) => (userId = id),
    });
    const light = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: '"Cupom da padaria, total R$ 31,90"\nmais nada' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      }),
    });
    await describeAttachments(db, userId, [photo], reader, { settings: { ...settings, lightModel: 'autor/leve' }, createModel: () => light, conversationId: c.id });
    expect(JSON.stringify(light.doGenerateCalls[0].prompt)).toContain(b64('file:///a/cupom.jpg'));
    const [user] = await loadMessages(db, c.id);
    expect(user.parts[0]).toMatchObject({ type: 'attachment', note: 'Cupom da padaria, total R$ 31,90' });
    for (let turn = 0; turn < KEEP_FULL_TURNS; turn++) await ask(c.id, `pergunta ${turn}`);
    const sent = JSON.stringify((await ask(c.id, 'e aí?')).doStreamCalls[0].prompt);
    expect(sent).toContain('cupom.jpg · Cupom da padaria, total R$ 31,90');
  });
});

describe('runPersistedTurn', () => {
  it('stores the lines the message went with and sends them the same on the next turn, for the prompt cache', async () => {
    const c = await createConversation(db, { title: 'Oi', origin: 'app' });
    const first = scripted([step(text('a', ['Oi.']))]);
    await runPersistedTurn({ db, conversationId: c.id, userText: 'oi', settings, createModel: () => first, now: () => 0 });
    const [user] = await loadMessages(db, c.id);
    expect(user.stamp).toBe(nowLine(0));
    const firstPrompt = first.doStreamCalls[0].prompt;
    const second = scripted([step(text('b', ['Tudo.']))]);
    await runPersistedTurn({ db, conversationId: c.id, userText: 'tudo bem?', settings, createModel: () => second, now: () => 60_000 });
    const secondPrompt = second.doStreamCalls[0].prompt;
    // Everything the first request sent (system and first message) is a prefix of the second one.
    expect(secondPrompt.slice(0, firstPrompt.length)).toEqual(firstPrompt);
    expect(JSON.stringify(secondPrompt.at(-1))).toContain(nowLine(60_000).slice(0, 40));
  });

  it('stores text and tool calls in stream order', async () => {
    const c = await createConversation(db, { title: 'Registra…', origin: 'app' });
    const model = scripted([
      step([...text('a', ['Vou ', 'registrar.']), { type: 'tool-call', toolCallId: 'c1', toolName: 'finance__add', input: '{"amount":38}' }], 'tool-calls'),
      step(text('b', ['Anotado.'])),
    ]);
    const result = await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'registra 38 de padaria',
      settings,
      createModel: () => model,
      tools: [addTool],
    });
    expect(result.status).toBe('done');
    const [user, reply] = await loadMessages(db, c.id);
    expect(user.parts).toEqual([{ type: 'text', text: 'registra 38 de padaria' }]);
    expect(reply.status).toBe('done');
    expect(reply.parts.map((p) => (p.type === 'text' ? p.text : p.type === 'tool' ? `${p.name}:${p.state}` : p.name))).toEqual([
      'Vou registrar.',
      'finance.add:done',
      'Anotado.',
    ]);
  });

  it('sends the stored history, tools included, on the next turn', async () => {
    const c = await createConversation(db, { title: 'Registra…', origin: 'app' });
    await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'registra 38 de padaria',
      settings,
      createModel: () =>
        scripted([
          step([{ type: 'tool-call', toolCallId: 'c1', toolName: 'finance__add', input: '{"amount":38}' }], 'tool-calls'),
          step(text('b', ['Anotado.'])),
        ]),
      tools: [addTool],
    });
    const second = scripted([step(text('t', ['Apaguei.']))]);
    await runPersistedTurn({ db, conversationId: c.id, userText: 'apaga o que você registrou', settings, createModel: () => second, tools: [addTool] });
    const prompt = JSON.stringify(second.doStreamCalls[0].prompt);
    expect(prompt).toContain('finance__add');
    expect(prompt).toContain('Anotado: R$ 38,00.');
    expect(prompt).toContain('apaga o que você registrou');
  });

  it('stores an error reply with its status, and keeps it away from the model', async () => {
    const c = await createConversation(db, { title: 'Oi', origin: 'app' });
    const result = await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'oi',
      settings: { ...settings, connections: { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null } },
      createModel: () => scripted([]),
    });
    expect(result).toMatchObject({ status: 'setup', reply: MESSAGES.noProvider });
    const [, reply] = await loadMessages(db, c.id);
    expect(reply).toMatchObject({ status: 'setup', parts: [{ type: 'text', text: MESSAGES.noProvider }] });

    const next = scripted([step(text('t', ['Oi.']))]);
    await runPersistedTurn({ db, conversationId: c.id, userText: 'e agora?', settings, createModel: () => next });
    expect(JSON.stringify(next.doStreamCalls[0].prompt)).not.toContain(MESSAGES.noProvider);
  });

  it('keeps what arrived when the turn is cancelled', async () => {
    const c = await createConversation(db, { title: 'Oi', origin: 'app' });
    const controller = new AbortController();
    const result = await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'me explica com calma',
      settings,
      createModel: () => scripted([step(text('t', ['Primeira parte. ', 'Segunda.']))]),
      signal: controller.signal,
      onText: () => controller.abort(),
    });
    expect(result.status).toBe('cancelled');
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.status).toBe('cancelled');
    expect(reply.parts[0]).toMatchObject({ type: 'text', text: 'Primeira parte. ' });
  });
});

describe('titleConversation', () => {
  it('titles only after the first answered turn, and only once', async () => {
    const c = await createConversation(db, { title: 'Quanto gastei…', origin: 'app' });
    const createModel = jest.fn(() =>
      new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text', text: 'Gastos com mercado' }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
          warnings: [],
        }),
      }),
    );
    const deps = { settings: { ...settings, lightModel: 'autor/leve' }, createModel };
    await titleConversation(db, c, 'quanto gastei?', { status: 'failed', reply: MESSAGES.offline }, deps);
    expect(createModel).not.toHaveBeenCalled();
    await titleConversation(db, c, 'quanto gastei?', { status: 'done', reply: 'R$ 842,30.' }, deps);
    expect(await getConversation(db, c.id)).toMatchObject({ title: 'Gastos com mercado', titleStatus: 'done' });
    await titleConversation(db, (await getConversation(db, c.id))!, 'e agora?', { status: 'done', reply: 'Ok.' }, deps);
    expect(createModel).toHaveBeenCalledTimes(1);
  });

  it('settles on the first words without a light model, offline', async () => {
    const c = await createConversation(db, { title: 'Quanto gastei…', origin: 'app' });
    const createModel = jest.fn();
    await titleConversation(db, c, 'quanto gastei?', { status: 'done', reply: 'R$ 842,30.' }, { settings, createModel });
    expect(createModel).not.toHaveBeenCalled();
    expect(await getConversation(db, c.id)).toMatchObject({ title: 'Quanto gastei…', titleStatus: 'local' });
  });
});

describe('runPersistedTurn ids', () => {
  it('reports the stored user message before the reply starts', async () => {
    const c = await createConversation(db, { title: 'Oi', origin: 'app' });
    const order: string[] = [];
    await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: 'oi',
      settings,
      createModel: () => scripted([step(text('t', ['Oi.']))]),
      onStored: (id) => order.push(`stored:${id}`),
      onParts: () => order.push('parts'),
    });
    const [userMessage] = await loadMessages(db, c.id);
    expect(order[0]).toBe(`stored:${userMessage.id}`);
  });
});

describe('screens (ADR 0016)', () => {
  const surface = {
    surfaceId: 'rotulo',
    catalogId: 'urn:edji:a2ui:catalog:1',
    components: [
      { id: 'root', component: 'Column' as const, children: ['kcal', 'save'] },
      { id: 'kcal', component: 'KeyValue' as const, label: 'Energia', value: '118 kcal' },
      { id: 'save', component: 'Button' as const, child: 'l', variant: 'primary' as const, action: { event: { name: 'guardar', context: { draft: 7 } } } },
      { id: 'l', component: 'Text' as const, text: 'Guardar' },
    ],
  };
  const preview = {
    name: 'nutrition.preview_food',
    description: 'Mostra o rótulo.',
    parameters: { type: 'object' as const, properties: {} },
    execute: async () => ({ ok: true, reply: 'Cartão mostrado.', surface }),
  };

  it('stores the screen with its call, keeps it from the model, and turns a tap into the next turn', async () => {
    const c = await createConversation(db, { title: 'Whey', origin: 'app' });
    const first = scripted([
      step([{ type: 'tool-call', toolCallId: 'c1', toolName: 'nutrition__preview_food', input: '{}' }], 'tool-calls'),
      step(text('a', ['Confere?'])),
    ]);
    await runPersistedTurn({ db, conversationId: c.id, userText: 'cadastra o whey', settings, createModel: () => first, tools: [preview] });
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.parts[0]).toMatchObject({ type: 'tool', name: 'nutrition.preview_food', surface });
    expect(JSON.stringify(first.doStreamCalls[1].prompt)).not.toContain('KeyValue');

    const second = scripted([step(text('b', ['Guardado.']))]);
    await runPersistedTurn({
      db,
      conversationId: c.id,
      userText: '',
      action: { type: 'action', surfaceId: 'rotulo', name: 'guardar', label: 'Guardar', context: { draft: 7 } },
      settings,
      createModel: () => second,
      tools: [preview],
    });
    const stored = await loadMessages(db, c.id);
    expect(stored[2].parts).toEqual([{ type: 'action', surfaceId: 'rotulo', name: 'guardar', label: 'Guardar', context: { draft: 7 } }]);
    const sent = JSON.stringify(second.doStreamCalls[0].prompt);
    expect(sent).toContain('[A pessoa tocou no botão \\"Guardar\\" da tela rotulo (evento guardar, contexto {\\"draft\\":7}).]');
    expect(sent).not.toContain('KeyValue');
  });
});
