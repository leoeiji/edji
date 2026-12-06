import type { SQLiteDatabase } from 'expo-sqlite';
import type { TurnStartEvent } from '@/agent/hooks';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, createConversation } from '@/core/chatStore';
import { applyMigrations } from '@/core/db';
import type { PluginContext } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import type { MemoryDeps } from '../deps';
import { memoryHooks } from '../hooks';
import { MEMORY_MIGRATIONS, addMemory } from '../store';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('@/core/attachmentFiles', () => ({ removeFiles: async () => {} }));
jest.mock('../deps', () => ({ DEFAULT_DEPS: {} }));

const NOW = new Date(2026, 10, 29, 10, 0).getTime();
let db: SQLiteDatabase;
let ctx: PluginContext;

const deps: MemoryDeps = {
  loadSettings: async () => ({ connections: { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null }, model: null, lightModel: null }),
  embedder: async () => null,
  createModel: () => {
    throw new Error('no model in these tests');
  },
  now: () => NOW,
};

beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
  await applyMigrations(db, 'memory', MEMORY_MIGRATIONS);
  ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] };
});

const fact = (text: string, now: number) => addMemory(db, { kind: 'fact', text, occurredOn: null, people: [], place: null }, { source: 'auto', now });
const start = (origin: TurnStartEvent['origin']): TurnStartEvent => ({ origin, model: 'a/b', instructions: 'Base', messages: [], tools: [] });
const turnStart = memoryHooks(deps)['turn.start']!;

describe('memory turn.start', () => {
  it('adds the facts noted before the conversation began, so its instructions never change', async () => {
    await fact('Mora em São Paulo', 1000);
    const c = await createConversation(db, { title: 'C', origin: 'app', now: 2000 });
    await fact('Mudou para Curitiba', 3000); // learned during it: already in its history

    const added = (await turnStart(start({ source: 'chat', conversationId: c.id }), ctx)) as { addInstructions: string };
    expect(added.addInstructions).toContain('Mora em São Paulo');
    expect(added.addInstructions).not.toContain('Curitiba');
    expect(added.addInstructions).not.toContain('Hoje é');
  });

  it('reads facts up to now in an unsaved voice session', async () => {
    await fact('Mudou para Curitiba', NOW - 1);
    const added = (await turnStart(start({ source: 'voice', voiceSessionId: 's1' }), ctx)) as { addInstructions: string };
    expect(added.addInstructions).toContain('Mudou para Curitiba');
  });

  it('gives the profile to a turn where the Edji speaks on its own (ADR 0019)', async () => {
    await fact('Mora em São Paulo', 1000);
    const added = (await turnStart(start({ source: 'proactive', routineRunId: 1 }), ctx)) as { addInstructions: string };
    expect(added.addInstructions).toContain('Mora em São Paulo');
  });

  it('gives nothing to routines or the light model', async () => {
    await fact('Mora em São Paulo', 1000);
    for (const source of ['routine', 'title', 'memory'] as const) {
      expect(await turnStart(start({ source }), ctx)).toBeUndefined();
    }
  });
});
