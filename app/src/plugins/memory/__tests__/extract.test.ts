import type { SQLiteDatabase } from 'expo-sqlite';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { TurnEndEvent } from '@/agent/hooks';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, addMessage, createConversation } from '@/core/chatStore';
import { applyMigrations } from '@/core/db';
import { USAGE_MIGRATIONS, USAGE_SCHEMA_ID } from '@/core/usage';
import { openTestDb } from '@/testing/nodeSqlite';
import type { MemoryDeps } from '../deps';
import { MAX_PER_TURN, canLearnFrom, extractFromTurn, onlySmallTalk, parseExtraction, ungrounded } from '../extract';
import { MEMORY_MIGRATIONS, addMemory, listMemories, setLearning } from '../store';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('@/core/attachmentFiles', () => ({ removeFiles: async () => {} }));
jest.mock('../deps', () => ({ DEFAULT_DEPS: {} }));

const NOW = new Date(2026, 10, 29, 10, 0).getTime();
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function answering(text: string, prompts: unknown[] = []) {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      return { content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] };
    },
    doStream: async () => ({ stream: simulateReadableStream({ chunks: [] }) as never }),
  });
}

function deps(reply: string, prompts: unknown[] = [], settings = { connections: { openrouterKey: 'sk-or-test', chatgpt: false, localUrl: null, localKey: null }, model: 'autor/grande', lightModel: 'autor/leve' }) {
  const createModel = jest.fn(() => answering(reply, prompts));
  const d: MemoryDeps = { loadSettings: async () => settings, embedder: async () => null, createModel, now: () => NOW };
  return { deps: d, createModel };
}

let db: SQLiteDatabase;

beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
  await applyMigrations(db, USAGE_SCHEMA_ID, USAGE_MIGRATIONS);
  await applyMigrations(db, 'memory', MEMORY_MIGRATIONS);
});

/** A saved conversation with one answered turn; returns the `turn.end` event of it. */
async function turn(userText: string, reply: string, source: 'chat' | 'voice' = 'chat', before?: string): Promise<TurnEndEvent> {
  const c = await createConversation(db, { title: 'Conversa', origin: 'app', now: 1 });
  if (before) {
    await addMessage(db, c.id, { role: 'user', status: 'done', parts: [{ type: 'text', text: 'Oi' }], now: 1 });
    await addMessage(db, c.id, { role: 'assistant', status: 'done', parts: [{ type: 'text', text: before }], now: 1 });
  }
  await addMessage(db, c.id, { role: 'user', status: 'done', parts: [{ type: 'text', text: userText }], now: 2 });
  const messageId = await addMessage(db, c.id, { role: 'assistant', status: 'done', parts: [{ type: 'text', text: reply }], now: 3 });
  return { origin: { source, conversationId: c.id, messageId }, model: 'autor/grande', status: 'done', reply, durationMs: 10 };
}

const SAID = 'Me mudei pra Curitiba e ontem jantei com a Marina';
const JSON_REPLY =
  '```json\n{"memories":[{"kind":"fact","text":"Mudou para Curitiba","quote":"me mudei pra Curitiba"},' +
  '{"kind":"event","text":"Jantou com a Marina","quote":"ontem jantei com a Marina","date":"2026-11-28","people":["Marina"]},' +
  '{"kind":"nota","text":"inválida","quote":"Marina"}]}\n```';

describe('parseExtraction', () => {
  it('reads JSON wrapped in fences or prose and drops what does not validate', () => {
    expect(parseExtraction(JSON_REPLY, '2026-11-29', SAID)).toEqual([
      { kind: 'fact', text: 'Mudou para Curitiba', occurredOn: null, people: [], place: null },
      { kind: 'event', text: 'Jantou com a Marina', occurredOn: '2026-11-28', people: ['Marina'], place: null },
    ]);
    expect(parseExtraction('Nada a anotar.', '2026-11-29', SAID)).toEqual([]);
    expect(parseExtraction('{"memories": "x"}', '2026-11-29', SAID)).toEqual([]);
  });

  it('keeps at most a few per turn', () => {
    const many = JSON.stringify({ memories: Array.from({ length: 9 }, (_, i) => ({ kind: 'fact', text: `Fato ${i}`, quote: 'Curitiba' })) });
    expect(parseExtraction(many.replace(/Fato \d/g, 'Mora em Curitiba'), '2026-11-29', SAID)).toHaveLength(MAX_PER_TURN);
  });

  it('drops what the person did not say: no quote, a deduction, the assistant arithmetic, a sentence to someone', () => {
    const said = 'Sou CLT e ganho 9.000 por mês; 40% cai no dia 15';
    const reply = JSON.stringify({
      memories: [
        { kind: 'fact', text: 'É CLT', quote: 'sou CLT' },
        { kind: 'fact', text: 'Mora no Brasil' },
        { kind: 'fact', text: 'Mora no Brasil', quote: 'moro no Brasil' },
        { kind: 'fact', text: 'Recebe 3.600 no dia 15', quote: '40% cai no dia 15' },
        { kind: 'fact', text: 'Seu nome é Ana', quote: 'Sou CLT' },
      ],
    });
    expect(parseExtraction(reply, '2026-11-29', said).map((m) => m.text)).toEqual(['É CLT']);
  });
});

describe('ungrounded', () => {
  const said = 'Ganho 9.000 por mês,   e 40% CAI no dia 15.';
  it('accepts a quote despite case, accents, spacing and punctuation, and numbers the person wrote', () => {
    expect(ungrounded({ text: 'Recebe 9000 por mês; 40% no dia 15', quote: 'ganho 9000 por mes e 40% cai' }, said)).toBeNull();
  });
  it('names why it rejects', () => {
    expect(ungrounded({ text: 'Recebe bem', quote: 42 }, said)).toBe('quote');
    expect(ungrounded({ text: 'Recebe 3.600 no dia 15', quote: 'cai no dia 15' }, said)).toBe('number');
    expect(ungrounded({ text: 'Você recebe no dia 15', quote: 'cai no dia 15' }, said)).toBe('person');
  });
});

describe('canLearnFrom', () => {
  const base = { status: 'done' as const, origin: { source: 'chat' as const, conversationId: 1, messageId: 2 } };
  it('learns only from answered turns of saved chat and voice conversations', () => {
    expect(canLearnFrom(base)).toBe(true);
    expect(canLearnFrom({ ...base, origin: { ...base.origin, source: 'voice' } })).toBe(true);
    expect(canLearnFrom({ ...base, status: 'failed' })).toBe(false);
    for (const source of ['routine', 'title', 'memory'] as const) expect(canLearnFrom({ ...base, origin: { ...base.origin, source } })).toBe(false);
    // An unsaved voice session has no conversation: it never becomes memory.
    expect(canLearnFrom({ status: 'done', origin: { source: 'voice', voiceSessionId: 's1' } })).toBe(false);
  });

  it('never learns from a turn that called a tool kept out of memory, like logging a meal', () => {
    expect(canLearnFrom({ ...base, keepOutOfMemory: true })).toBe(false);
  });
});

describe('extractFromTurn', () => {
  it('stores what the light model found, from that conversation', async () => {
    const event = await turn(SAID, 'Que legal! Bem-vindo a Curitiba.');
    const prompts: unknown[] = [];
    const { deps: d, createModel } = deps(JSON_REPLY, prompts);
    const added = await extractFromTurn(db, event, d);

    expect(createModel).toHaveBeenCalledWith(expect.objectContaining({ openrouterKey: 'sk-or-test' }), 'autor/leve');
    expect(added.map((m) => [m.kind, m.text, m.source, m.conversationId, m.messageId])).toEqual([
      ['fact', 'Mudou para Curitiba', 'auto', event.origin.conversationId, event.origin.messageId],
      ['event', 'Jantou com a Marina', 'auto', event.origin.conversationId, event.origin.messageId],
    ]);
    expect(JSON.stringify(prompts)).toContain('Pessoa: Me mudei pra Curitiba e ontem jantei com a Marina');
    expect(JSON.stringify(prompts)).toContain('2026-11-29');
  });

  it('shows the question the person answered, as context only', async () => {
    const event = await turn('Pode sim, sem problemas', 'Combinado.', 'chat', 'Quer que eu responda em inglês?');
    const prompts: unknown[] = [];
    await extractFromTurn(db, event, deps('{"memories":[]}', prompts).deps);
    expect(JSON.stringify(prompts)).toContain('Assistente, antes (só contexto): Quer que eu responda em inglês?');
  });

  it('counts the light model call as memory usage, never on the reply it read', async () => {
    const event = await turn('Tenho dois gatos', 'Anotado.');
    await extractFromTurn(db, event, deps('{"memories":[]}').deps);
    expect(await db.getAllAsync('SELECT source, conversation_id, message_id FROM usage_steps')).toEqual([
      { source: 'memory', conversation_id: event.origin.conversationId, message_id: null },
    ]);
  });

  it('does not store again what is already known', async () => {
    await addMemory(db, { kind: 'fact', text: 'Mudou para Curitiba', occurredOn: null, people: [], place: null }, { source: 'user', now: 1 });
    const event = await turn('Moro em Curitiba agora', 'Certo.');
    const prompts: unknown[] = [];
    const added = await extractFromTurn(db, event, deps('{"memories":[{"kind":"fact","text":"mudou para curitiba","quote":"Moro em Curitiba"}]}', prompts).deps);
    expect(added).toEqual([]);
    expect(JSON.stringify(prompts)).toContain('- Mudou para Curitiba');
  });

  it('calls no model for small talk, unless it answers a question', async () => {
    expect(onlySmallTalk('Valeu!! 👍')).toBe(true);
    expect(onlySmallTalk('ok, beleza')).toBe(true);
    expect(onlySmallTalk('ok, sou vegano')).toBe(false);
    expect(onlySmallTalk('tenho 2 gatos')).toBe(false);
    const thanks = deps(JSON_REPLY);
    expect(await extractFromTurn(db, await turn('valeu, obrigado!', 'De nada.'), thanks.deps)).toEqual([]);
    expect(thanks.createModel).not.toHaveBeenCalled();
    const answer = deps('{"memories":[]}');
    await extractFromTurn(db, await turn('Pode sim', 'Combinado.', 'chat', 'Quer que eu responda em inglês?'), answer.deps);
    expect(answer.createModel).toHaveBeenCalled();
  });

  it('calls no model with learning off, without a light model, or for a routine', async () => {
    const event = await turn('Tenho dois gatos', 'Anotado.');
    const off = deps(JSON_REPLY);
    await setLearning(db, false);
    expect(await extractFromTurn(db, event, off.deps)).toEqual([]);
    await setLearning(db, true);
    const noLight = deps(JSON_REPLY, [], { connections: { openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null }, model: 'a/b', lightModel: null as unknown as string });
    expect(await extractFromTurn(db, event, noLight.deps)).toEqual([]);
    const routine = deps(JSON_REPLY);
    expect(await extractFromTurn(db, { ...event, origin: { source: 'routine', routineRunId: 1 } }, routine.deps)).toEqual([]);
    expect(off.createModel).not.toHaveBeenCalled();
    expect(noLight.createModel).not.toHaveBeenCalled();
    expect(routine.createModel).not.toHaveBeenCalled();
    expect(await listMemories(db, 'fact')).toEqual([]);
  });
});
