import type { SQLiteDatabase } from 'expo-sqlite';
import { applyMigrations } from '@/core/db';
import type { PluginContext, Tool } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import type { MemoryDeps } from '../deps';
import { MEMORY_MIGRATIONS, addMemory, listMemories } from '../store';
import { memoryLine, memoryTools } from '../tools';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('../deps', () => ({ DEFAULT_DEPS: {} }));

const NOW = new Date(2026, 10, 29, 10, 0).getTime();
let db: SQLiteDatabase;
let ctx: PluginContext;
let tools: Record<string, Tool<any>>;

beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, 'memory', MEMORY_MIGRATIONS);
  ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] };
  const deps: MemoryDeps = {
    loadSettings: async () => ({ connections: { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null }, model: null, lightModel: null }),
    embedder: async () => null,
    createModel: () => {
      throw new Error('no model');
    },
    now: () => NOW,
  };
  tools = Object.fromEntries(memoryTools(deps).map((t) => [t.name, t]));
});

const call = { callId: 'c1', origin: { source: 'chat' as const, conversationId: 7, messageId: 9 } };

describe('memory tools', () => {
  it('are never routine actions: a notification must not touch the memory', () => {
    expect(Object.values(tools).some((t) => t.routineAction)).toBe(false);
  });

  it('remember what the person asked, from the conversation that asked', async () => {
    const r = await tools['memory.remember'].run({ kind: 'fact', text: 'É alérgico a camarão' }, ctx, call);
    expect(r).toEqual({ ok: true, reply: expect.stringMatching(/^Anotado \(#\d+\)\.$/) });
    const [m] = await listMemories(db, 'fact');
    expect([m.text, m.source, m.conversationId, m.messageId]).toEqual(['É alérgico a camarão', 'user', 7, 9]);
    expect(ctx.notifyChanged).toHaveBeenCalled();
  });

  it('date an event without a day with today, and refuse a bad one', async () => {
    await tools['memory.remember'].run({ kind: 'event', text: 'Foi ao dentista' }, ctx, call);
    expect((await listMemories(db, 'event'))[0].occurredOn).toBe('2026-11-29');
    expect((await tools['memory.remember'].run({ kind: 'event', text: 'x', date: 'ontem' }, ctx, call)).ok).toBe(false);
  });

  it('forget by id, and say when the id does not exist', async () => {
    const m = await addMemory(db, { kind: 'fact', text: 'Mora em São Paulo', occurredOn: null, people: [], place: null }, { source: 'auto', now: 1 });
    expect(await tools['memory.forget'].run({ id: m.id }, ctx)).toEqual({ ok: true, reply: 'Esquecido: “Mora em São Paulo”.' });
    expect(await tools['memory.forget'].run({ id: m.id }, ctx)).toEqual({ ok: false, reply: `Não achei a memória #${m.id}.` });
  });

  it('search returns one line per memory, with id', async () => {
    const m = await addMemory(db, { kind: 'event', text: 'Jantou no restaurante japonês', occurredOn: '2026-11-22', people: ['Marina'], place: 'Centro' }, { source: 'auto', now: 1 });
    expect((await tools['memory.search'].run({ query: 'restaurante' }, ctx, call)).reply).toBe(
      `#${m.id} · acontecimento · 2026-11-22 · Jantou no restaurante japonês (com Marina; Centro)`,
    );
    expect((await tools['memory.search'].run({ query: 'viagem' }, ctx, call)).reply).toBe('Nada encontrado na memória.');
  });

  it('list events of a period even with the days swapped', async () => {
    await addMemory(db, { kind: 'event', text: 'Cinema com a Inês', occurredOn: '2026-11-21', people: ['Inês'], place: null }, { source: 'auto', now: 1 });
    const r = await tools['memory.events'].run({ from: '2026-11-28', to: '2026-11-20', person: 'ines' }, ctx);
    expect(r.reply).toContain('Cinema com a Inês');
    expect((await tools['memory.events'].run({ from: '2026-11-01', to: '2026-11-02' }, ctx)).reply).toBe('Nenhum acontecimento entre 2026-11-01 e 2026-11-02.');
  });

  it('write facts with the day they were noted', () => {
    const fact = { id: 3, kind: 'fact' as const, text: 'Mudou para Curitiba', occurredOn: null, people: [], place: null, source: 'auto' as const, conversationId: null, messageId: null, createdAt: NOW, updatedAt: NOW };
    expect(memoryLine(fact)).toBe('#3 · fato · 2026-11-29 · Mudou para Curitiba');
  });
});
