import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { SQLiteDatabase } from 'expo-sqlite';
import { DENIED_TOOL, INTERRUPTED_TOOL, UNANSWERED_TOOL, type AgentTool, type ToolPart } from '@/agent/agent';
import { openTestDb } from '@/testing/nodeSqlite';
import { applyMigrations } from '../db';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, closeInterruptedMessages, createConversation, decideApproval, loadMessages } from '../chatStore';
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
const ISSUE = 'mcp_github__issue_write';

function issueTool(runs: Record<string, unknown>[]): AgentTool {
  return {
    name: ISSUE,
    modelName: ISSUE,
    description: 'Abre uma issue.',
    parameters: { type: 'object', properties: { title: { type: 'string' } } },
    needsApproval: true,
    execute: async (params) => {
      runs.push(params);
      return { ok: true, reply: 'Issue #12 aberta.' };
    },
  };
}

let db: SQLiteDatabase;
beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
});

async function pausedTurn(runs: Record<string, unknown>[], after: Part[][] = []) {
  const c = await createConversation(db, { title: 'Bug', origin: 'app' });
  const model = scripted([
    step([...text('a', ['Vou abrir a issue.']), call('c1', ISSUE, { title: 'Roda não gira' })], 'tool-calls'),
    ...after,
  ]);
  const deps = { db, conversationId: c.id, settings, createModel: () => model, tools: [issueTool(runs)] };
  const result = await runPersistedTurn({ ...deps, userText: 'abre uma issue: a roda não gira' });
  return { c, model, deps, result };
}

describe('a turn that waits for approval (ADR 0013)', () => {
  it('pauses without running the tool and stores the waiting call with its approval id', async () => {
    const runs: Record<string, unknown>[] = [];
    const { c, result } = await pausedTurn(runs);
    expect(result.status).toBe('approval');
    expect(runs).toEqual([]);
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.status).toBe('approval');
    const tool = reply.parts[1] as ToolPart;
    expect(tool).toMatchObject({ type: 'tool', id: 'c1', name: ISSUE, state: 'approval', input: { title: 'Roda não gira' } });
    expect(tool.approval?.id).toEqual(expect.any(String));
    expect(tool.approval?.decision).toBeUndefined();
  });

  it('offers Permitir and Recusar only on the waiting call of the paused reply', async () => {
    const { c } = await pausedTurn([]);
    const rows = chatRows(await loadMessages(db, c.id), null);
    const tool = rows.find((r) => r.kind === 'tool');
    expect(tool).toMatchObject({ kind: 'tool', approve: { messageId: expect.any(Number) } });
  });

  it('runs the call once approved and goes on in the same message', async () => {
    const runs: Record<string, unknown>[] = [];
    const { c, model, deps, result } = await pausedTurn(runs, [step(text('b', ['Pronto, abri a #12.']))]);
    const parts = await decideApproval(db, result.messageId, 'c1', 'approved');
    expect(parts).not.toBeNull();
    const resumed = await resumePersistedTurn({ ...deps, messageId: result.messageId });
    expect(resumed).toMatchObject({ status: 'done', reply: 'Pronto, abri a #12.', messageId: result.messageId });
    expect(runs).toEqual([{ title: 'Roda não gira' }]);

    const messages = await loadMessages(db, c.id);
    expect(messages).toHaveLength(2);
    expect(messages[1].status).toBe('done');
    expect(messages[1].parts).toEqual([
      { type: 'text', text: 'Vou abrir a issue.' },
      expect.objectContaining({ type: 'tool', id: 'c1', state: 'done', output: 'Issue #12 aberta.', input: { title: 'Roda não gira' } }),
      { type: 'text', text: 'Pronto, abri a #12.' },
    ]);
    // The model got the call's result, not a request for approval again.
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('Issue #12 aberta.');
  });

  it('tells the model the person refused, and never runs the call', async () => {
    const runs: Record<string, unknown>[] = [];
    const { c, model, deps, result } = await pausedTurn(runs, [step(text('b', ['Tudo bem, não abri.']))]);
    await decideApproval(db, result.messageId, 'c1', 'denied');
    const resumed = await resumePersistedTurn({ ...deps, messageId: result.messageId });
    expect(resumed?.status).toBe('done');
    expect(runs).toEqual([]);
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.parts[1]).toMatchObject({ state: 'failed', output: DENIED_TOOL, input: { title: 'Roda não gira' } });
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain(DENIED_TOOL);
  });

  it('expires the waiting call when the person writes something else, and the model reads it as not run', async () => {
    const runs: Record<string, unknown>[] = [];
    const { c, model, deps, result } = await pausedTurn(runs, [step(text('b', ['Certo.']))]);
    await runPersistedTurn({ ...deps, userText: 'deixa pra lá' });
    expect(runs).toEqual([]);
    const messages = await loadMessages(db, c.id);
    expect(messages[1].status).toBe('done');
    expect(messages[1].parts[1]).toMatchObject({ state: 'failed', output: UNANSWERED_TOOL });
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain(UNANSWERED_TOOL);
    // Too late to answer: nothing to decide, nothing to resume.
    expect(await decideApproval(db, result.messageId, 'c1', 'approved')).toBeNull();
    expect(await resumePersistedTurn({ ...deps, messageId: result.messageId })).toBeNull();
  });

  it('waits for every call of the step before resuming', async () => {
    const runs: Record<string, unknown>[] = [];
    const c = await createConversation(db, { title: 'Bugs', origin: 'app' });
    const model = scripted([
      step([call('c1', ISSUE, { title: 'Um' }), call('c2', ISSUE, { title: 'Dois' })], 'tool-calls'),
      step(text('b', ['Abri as duas.'])),
    ]);
    const deps = { db, conversationId: c.id, settings, createModel: () => model, tools: [issueTool(runs)] };
    const { messageId } = await runPersistedTurn({ ...deps, userText: 'abre duas issues' });
    await decideApproval(db, messageId, 'c1', 'approved');
    expect(await resumePersistedTurn({ ...deps, messageId })).toBeNull();
    await decideApproval(db, messageId, 'c2', 'approved');
    expect((await resumePersistedTurn({ ...deps, messageId }))?.status).toBe('done');
    expect(runs).toEqual([{ title: 'Um' }, { title: 'Dois' }]);
  });

  it('never replays an approval when the resume was cut off: the call shows as interrupted and never runs later', async () => {
    const runs: Record<string, unknown>[] = [];
    const { c, model, deps, result } = await pausedTurn(runs, [step(text('b', ['Certo.']))]);
    await decideApproval(db, result.messageId, 'c1', 'approved');
    const stopped = new AbortController();
    stopped.abort();
    expect((await resumePersistedTurn({ ...deps, messageId: result.messageId, signal: stopped.signal }))?.status).toBe('cancelled');
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.parts[1]).toMatchObject({ state: 'failed', output: INTERRUPTED_TOOL });

    await runPersistedTurn({ ...deps, userText: 'e aí?' });
    expect(runs).toEqual([]);
    const prompt = JSON.stringify(model.doStreamCalls.at(-1)!.prompt);
    expect(prompt).toContain(INTERRUPTED_TOOL);
    expect(prompt).not.toContain('approval');
  });

  it('keeps a paused reply waiting when the app reopens', async () => {
    const { c } = await pausedTurn([]);
    await closeInterruptedMessages(db);
    const [, reply] = await loadMessages(db, c.id);
    expect(reply.status).toBe('approval');
    expect(reply.parts[1]).toMatchObject({ state: 'approval' });
  });
});
