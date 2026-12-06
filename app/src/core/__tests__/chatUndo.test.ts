import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { AgentTool, ToolPart } from '@/agent/agent';
import { openTestDb } from '@/testing/nodeSqlite';
import { applyMigrations } from '../db';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, createConversation, decideApproval, loadMessages, markUndone } from '../chatStore';
import { chatRows } from '../chatView';
import { resumePersistedTurn, runPersistedTurn } from '../chatTurn';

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
const call = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool-call', toolCallId: id, toolName: name, input: JSON.stringify(input) }) as Part;

function scripted(steps: Part[][]) {
  let i = 0;
  return new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: steps[i++] }) as never }) });
}

const settings = { connections: { openrouterKey: 'sk-or-test', chatgpt: false, localUrl: null, localKey: null }, model: 'autor/modelo', lightModel: null };
const UNDO = { tool: 'calendar.undo', input: { change: 7 }, label: 'Dentista, Sexta, 11 de dez, 14:00–15:00' };

/** `calendar.cancel` as the agent gets it: asks first only for the event with guests. */
function cancelTool(runs: Record<string, unknown>[], asks: string[]): AgentTool {
  return {
    name: 'calendar.cancel',
    description: 'Cancela um evento.',
    parameters: { type: 'object', properties: { event: { type: 'string' } } },
    needsApproval: async (params) => {
      asks.push(String(params.event));
      return params.event === 'com-convidados';
    },
    execute: async (params) => {
      runs.push(params);
      return { ok: true, reply: 'Cancelado.', undo: UNDO };
    },
  };
}

let db: SQLiteDatabase;
beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
});

async function turn(event: string, after: Part[][] = [step(text('b', ['Feito.']))]) {
  const runs: Record<string, unknown>[] = [];
  const asks: string[] = [];
  const c = await createConversation(db, { title: 'Agenda', origin: 'app' });
  const model = scripted([step([call('c1', 'calendar__cancel', { event })], 'tool-calls'), ...after]);
  const deps = { db, conversationId: c.id, settings, createModel: () => model, tools: [cancelTool(runs, asks)] };
  const result = await runPersistedTurn({ ...deps, userText: 'cancela' });
  return { c, deps, result, runs, asks, model };
}

describe('a call that decides per input whether to ask first (ADR 0020)', () => {
  it('runs right away when the check says no, and stores how to undo it, never sending it to the model', async () => {
    const { c, result, runs, model } = await turn('sozinho');
    expect(result.status).toBe('done');
    expect(runs).toEqual([{ event: 'sozinho' }]);
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.parts[0]).toMatchObject({ type: 'tool', state: 'done', output: 'Cancelado.', undo: UNDO });
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).not.toContain('calendar.undo');
  });

  it('pauses when the check says yes, and runs once after the approval without asking again', async () => {
    const { result, runs, asks, deps } = await turn('com-convidados');
    expect(result.status).toBe('approval');
    expect(runs).toEqual([]);
    await decideApproval(db, result.messageId, 'c1', 'approved');
    const resumed = await resumePersistedTurn({ ...deps, messageId: result.messageId });
    expect(resumed?.status).toBe('done');
    expect(runs).toEqual([{ event: 'com-convidados' }]);
    // The SDK may check again on resume, but the stored answer stands: no second pause.
    expect(new Set(asks)).toEqual(new Set(['com-convidados']));
  });
});

describe('undo on a tool card (ADR 0020)', () => {
  it('offers Desfazer on the stored card, once, and shows it as done after', async () => {
    const { c, result } = await turn('sozinho');
    let rows = chatRows(await loadMessages(db, c.id), null);
    expect(rows.find((r) => r.kind === 'receipt')).toMatchObject({ undo: { messageId: result.messageId } });

    expect(await markUndone(db, result.messageId, 'c1')).toEqual(UNDO);
    expect(await markUndone(db, result.messageId, 'c1')).toBeNull();
    rows = chatRows(await loadMessages(db, c.id), null);
    const tool = rows.find((r) => r.kind === 'receipt');
    expect(tool).not.toHaveProperty('undo');
    expect((tool as { tool: ToolPart }).tool.undo).toEqual({ ...UNDO, done: true });
  });

  it('stops offering Desfazer once the undo expires', async () => {
    const { c } = await turn('sozinho');
    const messages = await loadMessages(db, c.id);
    const part = messages[1].parts[0] as ToolPart;
    part.undo = { ...UNDO, until: 1_000 };
    expect(chatRows(messages, null, new Map(), 999).find((r) => r.kind === 'receipt')).toHaveProperty('undo');
    expect(chatRows(messages, null, new Map(), 1_000).find((r) => r.kind === 'receipt')).not.toHaveProperty('undo');
  });

  it('has nothing to undo on a call that left no undo', async () => {
    const { result } = await turn('sozinho');
    expect(await markUndone(db, result.messageId, 'outra')).toBeNull();
  });
});

