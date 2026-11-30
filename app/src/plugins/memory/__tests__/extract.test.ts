import type { SQLiteDatabase } from 'expo-sqlite';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { TurnEndEvent } from '@/agent/hooks';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, addMessage, createConversation } from '@/core/chatStore';
import { applyMigrations } from '@/core/db';
import { USAGE_MIGRATIONS, USAGE_SCHEMA_ID } from '@/core/usage';
import { openTestDb } from '@/testing/nodeSqlite';
import type { MemoryDeps } from '../deps';
import { MAX_PER_TURN, canLearnFrom, extractFromTurn, parseExtraction } from '../extract';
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

function deps(reply: string, prompts: unknown[] = [], settings = { apiKey: 'sk-or-test', model: 'autor/grande', lightModel: 'autor/leve' }) {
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
async function turn(userText: string, reply: string, source: 'chat' | 'voice' = 'chat'): Promise<TurnEndEvent> {
  const c = await createConversation(db, { title: 'Conversa', origin: 'app', now: 1 });
  await addMessage(db, c.id, { role: 'user', status: 'done', parts: [{ type: 'text', text: userText }], now: 2 });
  const messageId = await addMessage(db, c.id, { role: 'assistant', status: 'done', parts: [{ type: 'text', text: reply }], now: 3 });
  return { origin: { source, conversationId: c.id, messageId }, model: 'autor/grande', status: 'done', reply, durationMs: 10 };
}

const JSON_REPLY =
  '```json\n{"memories":[{"kind":"fact","text":"Mudou para Curitiba"},{"kind":"event","text":"Jantou com a Marina","date":"2026-11-28","people":["Marina"]},{"kind":"nota","text":"inválida"}]}\n```';

describe('parseExtraction', () => {
  it('reads JSON wrapped in fences or prose and drops what does not validate', () => {
    expect(parseExtraction(JSON_REPLY, '2026-11-29')).toEqual([
      { kind: 'fact', text: 'Mudou para Curitiba', occurredOn: null, people: [], place: null },
      { kind: 'event', text: 'Jantou com a Marina', occurredOn: '2026-11-28', people: ['Marina'], place: null },
    ]);
    expect(parseExtraction('Nada a anotar.', '2026-11-29')).toEqual([]);
    expect(parseExtraction('{"memories": "x"}', '2026-11-29')).toEqual([]);
  });

  it('keeps at most a few per turn', () => {
    const many = JSON.stringify({ memories: Array.from({ length: 9 }, (_, i) => ({ kind: 'fact', text: `Fato ${i}` })) });
    expect(parseExtraction(many, '2026-11-29')).toHaveLength(MAX_PER_TURN);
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
});

describe('extractFromTurn', () => {
  it('stores what the light model found, from that conversation', async () => {
    const event = await turn('Me mudei pra Curitiba e ontem jantei com a Marina', 'Que legal! Bem-vindo a Curitiba.');
    const prompts: unknown[] = [];
    const { deps: d, createModel } = deps(JSON_REPLY, prompts);
    const added = await extractFromTurn(db, event, d);

    expect(createModel).toHaveBeenCalledWith('sk-or-test', 'autor/leve');
    expect(added.map((m) => [m.kind, m.text, m.source, m.conversationId, m.messageId])).toEqual([
      ['fact', 'Mudou para Curitiba', 'auto', event.origin.conversationId, event.origin.messageId],
      ['event', 'Jantou com a Marina', 'auto', event.origin.conversationId, event.origin.messageId],
    ]);
    expect(JSON.stringify(prompts)).toContain('Pessoa: Me mudei pra Curitiba e ontem jantei com a Marina');
    expect(JSON.stringify(prompts)).toContain('2026-11-29');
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
    const added = await extractFromTurn(db, event, deps('{"memories":[{"kind":"fact","text":"mudou para curitiba"}]}', prompts).deps);
    expect(added).toEqual([]);
    expect(JSON.stringify(prompts)).toContain('- Mudou para Curitiba');
  });

  it('calls no model with learning off, without a light model, or for a routine', async () => {
    const event = await turn('Tenho dois gatos', 'Anotado.');
    const off = deps(JSON_REPLY);
    await setLearning(db, false);
    expect(await extractFromTurn(db, event, off.deps)).toEqual([]);
    await setLearning(db, true);
    const noLight = deps(JSON_REPLY, [], { apiKey: 'k', model: 'a/b', lightModel: null as unknown as string });
    expect(await extractFromTurn(db, event, noLight.deps)).toEqual([]);
    const routine = deps(JSON_REPLY);
    expect(await extractFromTurn(db, { ...event, origin: { source: 'routine', routineRunId: 1 } }, routine.deps)).toEqual([]);
    expect(off.createModel).not.toHaveBeenCalled();
    expect(noLight.createModel).not.toHaveBeenCalled();
    expect(routine.createModel).not.toHaveBeenCalled();
    expect(await listMemories(db, 'fact')).toEqual([]);
  });
});
