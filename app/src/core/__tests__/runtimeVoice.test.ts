import { simulateReadableStream } from 'ai';
import type { PendingCommand } from '../../../modules/edji-assistant';
import { listConversations, loadMessages, SAVE_VOICE_SETTING, setSetting } from '../chatStore';
import { getDb } from '../db';
import { addServer, setToolAccess, syncTools } from '../mcp/store';
import { NEEDS_CHAT } from '../mcp/tools';
import { VOICE_APPROVAL, ensureReady, processPendingCommands } from '../runtime';

type Part = Parameters<typeof simulateReadableStream>[0]['chunks'][number];
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const step = (body: Part[], reason: 'stop' | 'tool-calls' = 'stop') =>
  [{ type: 'stream-start', warnings: [] }, ...body, { type: 'finish', finishReason: { unified: reason, raw: reason }, usage }] as Part[];
const say = (s: string) => [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: s }, { type: 'text-end', id: 't' }] as Part[];

let mockSteps: Part[][] = [];
let mockPrompts: unknown[] = [];

jest.mock('expo-sqlite', () => {
  const { openTestDb: open } = jest.requireActual('@/testing/nodeSqlite');
  const db = open();
  return { openDatabaseAsync: jest.fn(async () => db) };
});
jest.mock('@/agent/settings', () => ({ loadModelSettings: jest.fn(async () => ({ connections: { openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null }, model: 'autor/modelo', lightModel: null })) }));
jest.mock('@/agent/openrouter', () => {
  const { simulateReadableStream: simulate } = jest.requireActual('ai');
  const { MockLanguageModelV4: Mock } = jest.requireActual('ai/test');
  return {
    openRouterModel: jest.fn(
      () =>
        new Mock({
          doStream: async (options: { prompt: unknown }) => {
            mockPrompts.push(options.prompt);
            return { stream: simulate({ chunks: mockSteps.shift() ?? [] }) };
          },
        }),
    ),
  };
});

const mockNative = {
  pendingCommands: jest.fn<Promise<PendingCommand[]>, []>(),
  completeCommand: jest.fn(async () => true),
  pushReply: jest.fn(() => true),
  pushTool: jest.fn(() => true),
  markSaved: jest.fn(() => true),
  isWaiting: jest.fn(() => true),
  heartbeat: jest.fn(() => true),
  log: jest.fn(),
};
jest.mock('../../../modules/edji-assistant', () => ({
  get EdjiAssistant() {
    return mockNative;
  },
  assistantLog: jest.fn(),
}));

const voice = (id: number, text: string, sessionId = 's-1'): PendingCommand => ({ id, text, createdAt: 0, sessionId, history: [], audioPath: null });

beforeEach(async () => {
  jest.clearAllMocks();
  mockSteps = [];
  mockPrompts = [];
  const db = await getDb();
  await db.execAsync('DELETE FROM chat_conversations').catch(() => {});
  await db.execAsync('DELETE FROM app_settings').catch(() => {});
});

describe('voice commands with saving on', () => {
  it('store the session as a voice conversation and send its history on the next turn', async () => {
    mockSteps = [step(say('R$ 842,30.')), step(say('Em outubro foram R$ 751,10.'))];
    mockNative.pendingCommands
      .mockResolvedValueOnce([voice(1, 'quanto gastei com mercado?')])
      .mockResolvedValueOnce([voice(2, 'e em outubro?')])
      .mockResolvedValueOnce([]);

    await processPendingCommands();

    const [conversation] = await listConversations(await getDb());
    expect(conversation).toMatchObject({ origin: 'voice', voiceSessionId: 's-1', title: 'Quanto gastei com mercado', titleStatus: 'local' });
    expect(await loadMessages(await getDb(), conversation.id)).toHaveLength(4);
    expect(JSON.stringify(mockPrompts[1])).toContain('R$ 842,30.');
    expect(mockNative.completeCommand).toHaveBeenLastCalledWith(2, 'done', 'Em outubro foram R$ 751,10.');
    expect(mockNative.markSaved).toHaveBeenCalledWith(2);
  });

  it('shows each tool call in the session with its Portuguese label', async () => {
    mockSteps = [
      step([{ type: 'tool-call', toolCallId: 'c1', toolName: 'finance__summary', input: '{}' }] as Part[], 'tool-calls'),
      step(say('R$ 842,30.')),
    ];
    mockNative.pendingCommands.mockResolvedValueOnce([voice(1, 'quanto gastei?')]).mockResolvedValueOnce([]);
    await processPendingCommands();
    expect(mockNative.pushTool.mock.calls.map((c) => (c as unknown[]).slice(1))).toEqual([
      ['c1', 'Finanças · Resumo do mês', 'running', 'tool'],
      ['c1', 'Finanças · Resumo do mês', 'done', 'tool'],
    ]);
  });
});

describe('voice commands with saving off', () => {
  it('store nothing and use the session history, as before', async () => {
    await setSetting(await getDb(), SAVE_VOICE_SETTING, '0');
    mockSteps = [step(say('Oi.'))];
    mockNative.pendingCommands
      .mockResolvedValueOnce([{ ...voice(1, 'e agora?'), history: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'Olá.' }] }])
      .mockResolvedValueOnce([]);
    await processPendingCommands();
    expect(await listConversations(await getDb())).toEqual([]);
    expect(mockNative.markSaved).not.toHaveBeenCalled();
    expect(JSON.stringify(mockPrompts[0])).toContain('Olá.');
  });
});

describe('voice commands with an MCP tool that asks (ADR 0013)', () => {
  const call = { type: 'tool-call', toolCallId: 'c1', toolName: 'mcp_github__issue_write', input: '{"title":"Roda"}' } as Part;

  beforeEach(async () => {
    await ensureReady();
    const db = await getDb();
    await db.execAsync('DELETE FROM mcp_tools; DELETE FROM mcp_servers;');
    const s = await addServer(db, { name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/x/issues' });
    await syncTools(db, s.id, [
      { name: 'issue_write', title: null, description: 'Abre issue.', parameters: { type: 'object', properties: {} }, readOnly: false, destructive: null },
    ]);
    await setToolAccess(db, s.id, 'issue_write', 'ask');
  });

  it('pause in a saved session, which sends the person to the chat to answer', async () => {
    mockSteps = [step([call], 'tool-calls')];
    mockNative.pendingCommands.mockResolvedValueOnce([voice(1, 'abre uma issue da roda')]).mockResolvedValueOnce([]);
    await processPendingCommands();
    expect(mockNative.pushTool).toHaveBeenCalledWith(1, 'c1', 'MCP github · issue_write', 'approval', 'tool');
    expect(mockNative.completeCommand).toHaveBeenCalledWith(1, 'done', VOICE_APPROVAL);
    const [conversation] = await listConversations(await getDb());
    const [, reply] = await loadMessages(await getDb(), conversation.id);
    expect(reply.status).toBe('approval');
  });

  it('refuse to run in a session that is not saved, since nobody could approve', async () => {
    await setSetting(await getDb(), SAVE_VOICE_SETTING, '0');
    mockSteps = [step([call], 'tool-calls'), step(say('Peça pelo chat.'))];
    mockNative.pendingCommands.mockResolvedValueOnce([voice(1, 'abre uma issue da roda')]).mockResolvedValueOnce([]);
    await processPendingCommands();
    expect(JSON.stringify(mockPrompts[1])).toContain(NEEDS_CHAT);
    expect(mockNative.completeCommand).toHaveBeenCalledWith(1, 'done', 'Peça pelo chat.');
  });
});
