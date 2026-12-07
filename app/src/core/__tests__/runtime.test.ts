import type { AgentRoutineRun, PendingCommand, PendingRoutineRun, RoutineToolRun } from '../../../modules/edji-assistant';
import { MESSAGES, PROACTIVE_INSTRUCTIONS, ROUTINE_INSTRUCTIONS, runAgent } from '@/agent/agent';
import type { ToolBeforeEvent } from '@/agent/hooks';
import { createDispatcher } from '../hooks';
import { NEEDS_CHAT } from '../mcp/tools';
import {
  agentInstructions,
  agentTools,
  messagesFor,
  proactiveTool,
  FEED_INSTRUCTIONS,
  processPendingCommands,
  processPendingRoutineRuns,
  promptFor,
  routineReport,
  runRoutineTool,
  voiceChip,
  WAITING_POLL_MS,
} from '../runtime';
import { transcribe } from '../transcription';

const mockDb: Record<string, jest.Mock> = {
  execAsync: jest.fn(),
  getFirstAsync: jest.fn(),
  getAllAsync: jest.fn(async () => [] as unknown[]),
  runAsync: jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
  // The finance plugin has migrations; they run against this same fake.
  withExclusiveTransactionAsync: jest.fn(async (fn: (tx: unknown) => Promise<void>): Promise<void> => fn(mockDb)),
};
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn(async () => mockDb) }));
jest.mock('@/agent/openrouter', () => ({ openRouterModel: jest.fn() }));
jest.mock('@/agent/settings', () => ({ loadModelSettings: jest.fn(async () => ({ connections: { openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null }, model: 'autor/modelo' })), loadConnections: jest.fn(async () => ({ openrouterKey: 'k', chatgpt: false, localUrl: null, localKey: null })) }));
jest.mock('../speechFiles', () => ({ saveSpeechAudio: jest.fn(), readRecording: jest.fn() }));
jest.mock('../transcription', () => ({ transcribe: jest.fn() }));
jest.mock('@/agent/agent', () => ({ ...jest.requireActual('@/agent/agent'), runAgent: jest.fn() }));

const mockNative = {
  pendingCommands: jest.fn<Promise<PendingCommand[]>, []>(),
  completeCommand: jest.fn(async () => true),
  pushReply: jest.fn(() => true),
  pushTool: jest.fn(() => true),
  markSaved: jest.fn(() => true),
  isWaiting: jest.fn(() => true),
  heartbeat: jest.fn(() => true),
  log: jest.fn(),
  pendingRoutineRuns: jest.fn<Promise<PendingRoutineRun[]>, []>(),
  completeRoutineRun: jest.fn(async () => true),
  permissionStatus: jest.fn(() => ({ calendar: 'granted' })),
  calendarInstance: jest.fn(async () => ({ id: 1, begin: 1, end: 2, organizer: true, guests: 3, writable: true })),
  getSttConfig: jest.fn(() => ({ engine: 'cloud', cloudModel: 'openai/whisper-1' })),
  setCommandTranscript: jest.fn(async () => true),
  failCommandTranscript: jest.fn(async () => {}),
};
jest.mock('../../../modules/edji-assistant', () => ({
  get EdjiAssistant() {
    return mockNative;
  },
  assistantLog: jest.fn(),
}));

const command = (id: number, text: string): PendingCommand => ({ id, text, createdAt: 0, sessionId: null, history: [], audioPath: null });
const mockedRunAgent = runAgent as jest.MockedFunction<typeof runAgent>;

beforeEach(() => {
  jest.clearAllMocks();
  mockNative.isWaiting.mockReturnValue(true);
});

describe('processPendingCommands', () => {
  it('answers a command stored while an earlier one was running', async () => {
    mockNative.pendingCommands
      .mockResolvedValueOnce([command(1, 'oi')])
      .mockResolvedValueOnce([command(2, 'e agora?')])
      .mockResolvedValueOnce([]);
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Oi.' });

    expect(await processPendingCommands()).toBe(2);
    expect(mockNative.completeCommand.mock.calls.map((c) => (c as unknown[])[0])).toEqual([1, 2]);
  });

  it('aborts when the session stops waiting, even if the model sends nothing', async () => {
    jest.useFakeTimers();
    mockNative.pendingCommands.mockResolvedValueOnce([command(1, 'oi')]).mockResolvedValueOnce([]);
    mockedRunAgent.mockImplementation(
      ({ signal }) =>
        new Promise((resolve) => signal!.addEventListener('abort', () => resolve({ status: 'cancelled', reply: '' }))),
    );

    const done = processPendingCommands();
    await jest.advanceTimersByTimeAsync(WAITING_POLL_MS);
    expect(mockNative.completeCommand).not.toHaveBeenCalled();
    mockNative.isWaiting.mockReturnValue(false);
    await jest.advanceTimersByTimeAsync(WAITING_POLL_MS);
    await done;
    expect(mockNative.completeCommand).toHaveBeenCalledWith(1, 'cancelled', '');
    jest.useRealTimers();
  });

  it('stops streaming once the session no longer takes the reply', async () => {
    mockNative.pendingCommands.mockResolvedValueOnce([command(1, 'oi')]).mockResolvedValueOnce([]);
    mockNative.pushReply.mockReturnValueOnce(false);
    let aborted = false;
    mockedRunAgent.mockImplementation(async ({ onText, signal }) => {
      onText?.('Oi');
      aborted = signal!.aborted;
      return { status: 'cancelled', reply: 'Oi' };
    });
    await processPendingCommands();
    expect(aborted).toBe(true);
  });
});

describe('recorded commands (ADR 0027)', () => {
  const recorded = (id: number): PendingCommand => ({ ...command(id, ''), audioPath: '/cache/stt-1.pcm' });
  const mockedTranscribe = transcribe as jest.MockedFunction<typeof transcribe>;

  it('transcribes in the cloud, hands the text to the session and answers it', async () => {
    mockNative.pendingCommands.mockResolvedValueOnce([recorded(7)]).mockResolvedValueOnce([]);
    mockedTranscribe.mockResolvedValueOnce({ ok: true, text: 'que horas são' });
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Meio-dia.' });

    expect(await processPendingCommands()).toBe(1);
    expect(mockedTranscribe.mock.calls[0][1]).toBe('openai/whisper-1');
    expect(mockNative.setCommandTranscript).toHaveBeenCalledWith(7, 'que horas são');
    expect(JSON.stringify(mockedRunAgent.mock.calls[0])).toContain('que horas são');
    expect(mockNative.completeCommand).toHaveBeenCalledWith(7, 'done', 'Meio-dia.');
  });

  it('leaves a failed transcription to the session, which falls back on the device', async () => {
    mockNative.pendingCommands.mockResolvedValueOnce([recorded(8)]).mockResolvedValueOnce([]);
    mockedTranscribe.mockResolvedValueOnce({ ok: false, reason: 'A transcrição demorou' });

    expect(await processPendingCommands()).toBe(0);
    expect(mockNative.failCommandTranscript).toHaveBeenCalledWith(8, 'A transcrição demorou');
    expect(mockedRunAgent).not.toHaveBeenCalled();
    expect(mockNative.completeCommand).not.toHaveBeenCalled();
  });

  it('drops the text when the session stopped waiting for it', async () => {
    mockNative.pendingCommands.mockResolvedValueOnce([recorded(9)]).mockResolvedValueOnce([]);
    mockedTranscribe.mockResolvedValueOnce({ ok: true, text: 'oi' });
    mockNative.setCommandTranscript.mockResolvedValueOnce(false);

    expect(await processPendingCommands()).toBe(0);
    expect(mockedRunAgent).not.toHaveBeenCalled();
  });
});

describe('voice origin', () => {
  it('marks an unsaved voice turn as voice, with its session', async () => {
    mockNative.pendingCommands.mockResolvedValueOnce([{ ...command(1, 'oi'), sessionId: 's1' }]).mockResolvedValueOnce([]);
    // Saving voice conversations is off; other reads (migrations) see nothing.
    mockDb.getFirstAsync.mockImplementation(async (sql: string) => (sql.includes('FROM app_settings') ? { value: '0' } : null));
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Oi.' });
    await processPendingCommands();
    expect(mockedRunAgent.mock.calls[0][0].origin).toEqual({ source: 'voice', voiceSessionId: 's1' });
    mockDb.getFirstAsync.mockReset();
  });
});

describe('messagesFor', () => {
  it('puts the new transcript after the session history', () => {
    const history = [
      { role: 'user' as const, content: 'qual a capital do Peru?' },
      { role: 'assistant' as const, content: 'Lima.' },
    ];
    expect(messagesFor({ text: 'e da Bolívia?', history })).toEqual([...history, { role: 'user', content: 'e da Bolívia?' }]);
  });
});

describe('agent tools', () => {
  it('offers the tools of the enabled plugins in voice commands', async () => {
    mockNative.pendingCommands.mockResolvedValueOnce([command(1, 'quais rotinas eu tenho?')]).mockResolvedValueOnce([]);
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Nenhuma.' });
    await processPendingCommands();
    expect(mockedRunAgent.mock.calls[0][0].tools?.map((t) => t.name)).toContain('routines.create');
  });
});

describe('calendar writes (ADR 0020)', () => {
  const WRITES = ['calendar.add', 'calendar.move', 'calendar.cancel', 'calendar.undo'];

  it('never reach a proactive turn or a routine; reads do reach the proactive turn', async () => {
    const proactive = (await agentTools(proactiveTool)).map((t) => t.name);
    expect(proactive).toEqual(expect.arrayContaining(['calendar.events', 'calendar.search', 'calendar.free', 'calendar.calendars']));
    expect(proactive.filter((n) => WRITES.includes(n))).toEqual([]);
    const routine = (await agentTools((t) => t.routineAction === true)).map((t) => t.name);
    expect(routine.filter((n) => n.startsWith('calendar.'))).toEqual([]);
  });

  it('pause for approval where someone can answer, and refuse where nobody can', async () => {
    const withApprovals = (await agentTools(undefined, undefined, { approvals: true })).find((t) => t.name === 'calendar.move')!;
    expect(typeof withApprovals.needsApproval).toBe('function');
    expect(await (withApprovals.needsApproval as (p: Record<string, unknown>) => Promise<boolean>)({ event: '1@1' })).toBe(true);

    const without = (await agentTools()).find((t) => t.name === 'calendar.move')!;
    expect(without.needsApproval).toBeUndefined();
    expect(await without.execute({ event: '1@1', start: '2026-12-07T16:00' })).toEqual({ ok: false, reply: NEEDS_CHAT });
    expect((await agentTools()).find((t) => t.name === 'calendar.add')!.needsApproval).toBeUndefined();
  });
});

describe('processPendingRoutineRuns', () => {
  const run = (id: number, reply: AgentRoutineRun['reply'] = 'silent'): AgentRoutineRun => ({
    id,
    routineId: 'r1',
    kind: 'ask_agent',
    prompt: 'Registre: Compra aprovada de R$ 45,90 em PADARIA',
    reply,
    firedAt: 0,
    proactive: false,
    conversationId: null,
  });
  const toolRun = (id: number, tool: string, args: Record<string, unknown>): RoutineToolRun => ({
    id,
    routineId: 'r1',
    kind: 'run_tool',
    tool,
    args,
    firedAt: 0,
  });

  it('calls the plugin tool of a run_tool firing directly, without the model', async () => {
    const firings: PendingRoutineRun[] = [
      toolRun(8, 'finance.add', { amount: 45.9, direction: 'out', description: 'PADARIA X', dedupKey: 'k|1' }),
    ];
    mockNative.pendingRoutineRuns.mockResolvedValueOnce(firings);

    expect(await processPendingRoutineRuns()).toBe(1);
    expect(mockedRunAgent).not.toHaveBeenCalled();
    // The reply quotes the notification, so the run log keeps a generic detail.
    expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(8, 'done', 'finance.add: feito', null, null);
  });

  it('fails a run_tool firing the tool refuses, so it reaches the failure queue', async () => {
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([toolRun(9, 'finance.add', { amount: null, direction: 'out', description: 'x' })]);
    await processPendingRoutineRuns();
    expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(9, 'failed', 'Valor inválido. Use um número maior que zero, em reais.', null, null);
  });

  it('blocks a run_tool firing whose plugin is off or whose tool is not a routine action', async () => {
    // Every read of the plugin states in this run (the hooks load them too) sees finance off.
    mockDb.getAllAsync.mockImplementation(async (sql: string) => (sql.includes('plugin_state') ? [{ id: 'finance', enabled: 0 }] : []));
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([toolRun(10, 'finance.add', {})]);
    await processPendingRoutineRuns();
    mockDb.getAllAsync.mockImplementation(async () => []);
    expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(10, 'blocked', 'finance.add não está disponível (plugin desligado?)', null, null);

    mockNative.pendingRoutineRuns.mockResolvedValueOnce([toolRun(11, 'finance.summary', {})]);
    await processPendingRoutineRuns();
    expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(11, 'blocked', 'finance.summary não está disponível (plugin desligado?)', null, null);
  });

  it('runs the queued prompt without the routines tools and with the routine instructions', async () => {
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([run(7, 'notify')]);
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Gasto de R$ 45,90 registrado.' });

    expect(await processPendingRoutineRuns()).toBe(1);
    const input = mockedRunAgent.mock.calls[0][0];
    expect(input.messages).toEqual([{ role: 'user', content: 'Registre: Compra aprovada de R$ 45,90 em PADARIA' }]);
    expect(input.instructions).toBe(ROUTINE_INSTRUCTIONS);
    // Only routine actions: never routines tools, never finance.delete.
    expect(input.tools?.map((t) => t.name)).toEqual(['finance.add', 'nutrition.remind_if_missing']);
    expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(7, 'done', 'Agente respondeu', 'Gasto de R$ 45,90 registrado.', null);
  });

  it('runs a proactive firing with reading tools only and the proactive instructions', async () => {
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([{ ...run(12, 'silent'), proactive: true, prompt: 'Prepare o bom dia.' }]);
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Bom dia.' });
    await processPendingRoutineRuns();
    const input = mockedRunAgent.mock.calls[0][0];
    expect(input.instructions).toBe(PROACTIVE_INSTRUCTIONS);
    expect(input.origin).toEqual({ source: 'proactive', routineRunId: 12 });
    const names = input.tools?.map((t) => t.name) ?? [];
    expect(names).toEqual(expect.arrayContaining(['finance.summary', 'memory.search', 'time.resolve']));
    // Nothing that writes, and never a wake-up of its own: the Edji can't keep waking itself.
    expect(names).not.toContain('finance.add');
    expect(names).not.toContain('routines.wake_at');
    expect(names.every((n) => !n.startsWith('routines.') && !n.startsWith('skills.'))).toBe(true);
  });

  it('delivers a conversation reply to the Edji conversation and links the notification to it', async () => {
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([{ ...run(13, 'conversation'), proactive: true }]);
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Bom dia. Hoje você tem uma reunião às 10h.' });
    mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 42 });
    await processPendingRoutineRuns();
    const inserts = mockDb.runAsync.mock.calls.map((c) => String(c[0]));
    expect(inserts.some((sql) => sql.includes('INSERT INTO chat_conversations'))).toBe(true);
    expect(inserts.some((sql) => sql.includes('INSERT INTO chat_messages'))).toBe(true);
    expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(
      13,
      'done',
      'Agente respondeu',
      'Bom dia. Hoje você tem uma reunião às 10h.',
      'edji://chat/42',
    );
  });

  describe('feed firings (ADR 0030)', () => {
    const feedOn = async (sql: string) => (sql.includes('plugin_state') ? [{ id: 'feed', enabled: 1 }] : []);
    const postRow = { id: 5, created_at: 0, topic: 'Seu dia', title: 'Chuva às 17h', summary: 'Leve guarda-chuva.', thumb_json: null, featured: 0, facts_json: '[]', blocks_json: '[]', sources_json: '[]', routine_run_id: 14, read_at: null, saved: 0, feedback: 0 };

    afterEach(() => {
      mockDb.getAllAsync.mockImplementation(async () => []);
      mockDb.getFirstAsync.mockReset();
    });

    it('gives a system routine the reading tools, the sources and feed.publish, and opens the post from the notification', async () => {
      mockDb.getAllAsync.mockImplementation(feedOn);
      mockDb.getFirstAsync.mockImplementation(async (sql: string) => (sql.includes('FROM feed_posts WHERE routine_run_id') ? postRow : null));
      mockNative.pendingRoutineRuns.mockResolvedValueOnce([{ ...run(14, 'feed'), proactive: true, prompt: 'Escreva o resumo da manhã.' }]);
      mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Publicado.' });
      await processPendingRoutineRuns();
      const input = mockedRunAgent.mock.calls[0][0];
      expect(input.instructions).toBe(`${PROACTIVE_INSTRUCTIONS} ${FEED_INSTRUCTIONS}`);
      const names = input.tools?.map((t) => t.name) ?? [];
      expect(names).toEqual(expect.arrayContaining(['feed.publish', 'feed.recent', 'feed.weather', 'feed.news', 'calendar.events', 'memory.search']));
      expect(names).not.toContain('finance.add');
      expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(14, 'done', 'Agente respondeu', 'Chuva às 17h', 'edji://feed/5');
    });

    it('tells a feed firing what the person found useful in recent posts', async () => {
      mockDb.getAllAsync.mockImplementation(async (sql: string) =>
        sql.includes('feedback != 0') ? [{ topic: 'Mercado', title: 'IVVB11 caiu 3,2%', feedback: 1 }] : feedOn(sql),
      );
      mockNative.pendingRoutineRuns.mockResolvedValueOnce([{ ...run(17, 'feed'), proactive: true }]);
      mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Publicado.' });
      await processPendingRoutineRuns();
      const { instructions } = mockedRunAgent.mock.calls[0][0];
      expect(instructions).toContain(`${PROACTIVE_INSTRUCTIONS} ${FEED_INSTRUCTIONS} O que a pessoa achou`);
      expect(instructions).toContain('foram úteis "IVVB11 caiu 3,2%" (Mercado).');
    });

    it('answers in the Edji conversation when the Feed is off', async () => {
      mockNative.pendingRoutineRuns.mockResolvedValueOnce([{ ...run(15, 'feed'), proactive: true }]);
      mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Bom dia.' });
      mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 42 });
      await processPendingRoutineRuns();
      const input = mockedRunAgent.mock.calls[0][0];
      expect(input.instructions).toBe(PROACTIVE_INSTRUCTIONS);
      expect(input.tools?.map((t) => t.name)).not.toContain('feed.publish');
      expect(mockNative.completeRoutineRun).toHaveBeenCalledWith(15, 'done', 'Agente respondeu', 'Bom dia.', 'edji://chat/42');
    });

    it('never gives a routine of the person the memory or the calendar next to a web search', async () => {
      mockDb.getAllAsync.mockImplementation(feedOn);
      mockNative.pendingRoutineRuns.mockResolvedValueOnce([run(16, 'feed')]);
      mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Publicado.' });
      await processPendingRoutineRuns();
      const names = mockedRunAgent.mock.calls[0][0].tools?.map((t) => t.name) ?? [];
      expect(names).toEqual(expect.arrayContaining(['feed.publish', 'feed.recent', 'feed.quote', 'finance.add']));
      expect(names.filter((n) => /^(memory|calendar|context|screen|routines)\./.test(n))).toEqual([]);
    });
  });

  it('turns a wake-up into a reminder written from the request', () => {
    expect(promptFor({ routineId: 'edji:wake', prompt: 'ver se a entrega chegou' })).toContain('“ver se a entrega chegou”');
    expect(promptFor({ routineId: 'r1', prompt: 'Prepare o bom dia.' })).toBe('Prepare o bom dia.');
  });

  it('tells the agent the turn comes from the routine firing, for the hooks', async () => {
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([run(7)]);
    mockedRunAgent.mockResolvedValue({ status: 'done', reply: 'Registrado.' });
    await processPendingRoutineRuns();
    expect(mockedRunAgent.mock.calls[0][0].origin).toEqual({ source: 'routine', routineRunId: 7 });
  });

  it('runs a run_tool firing through the tool hooks, which may veto it', async () => {
    const seen: ToolBeforeEvent[] = [];
    const hooks = createDispatcher(
      [{ pluginId: 'guard', ctx: {} as never, hooks: { 'tool.before': (e) => (seen.push(e), { veto: 'Bloqueado pelo guarda.' }) } }],
      jest.fn(),
    );
    const report = await runRoutineTool({ id: 8, tool: 'finance.add', args: { amount: 45.9, direction: 'out', description: 'PADARIA X' } }, hooks);
    expect(report).toEqual({ outcome: 'failed', detail: 'Bloqueado pelo guarda.', notifyText: null });
    expect(seen[0]).toEqual(expect.objectContaining({ callId: 'routine-8', origin: { source: 'routine', routineRunId: 8 }, name: 'finance.add' }));
  });

  it('shows what a run_tool asks to notify, like the reminder of an empty meal', async () => {
    const report = await runRoutineTool({ id: 9, tool: 'nutrition.remind_if_missing', args: { meal: 'jantar' } });
    expect(report).toEqual({ outcome: 'done', detail: 'nutrition.remind_if_missing: feito', notifyText: 'Jantar ainda está vazio hoje. Toque para contar o que comeu.' });
  });

  it('does nothing when the queue is empty', async () => {
    mockNative.pendingRoutineRuns.mockResolvedValueOnce([]);
    expect(await processPendingRoutineRuns()).toBe(0);
    expect(mockedRunAgent).not.toHaveBeenCalled();
  });
});

describe('routineReport', () => {
  it('retries without network and never logs the reply', () => {
    expect(routineReport({ reply: 'silent' }, { status: 'failed', reply: MESSAGES.offline })).toEqual({
      outcome: 'retry',
      detail: MESSAGES.offline,
      notifyText: null,
    });
    expect(routineReport({ reply: 'silent' }, { status: 'done', reply: 'Gasto registrado: PADARIA' })).toEqual({
      outcome: 'done',
      detail: 'Agente respondeu',
      notifyText: null,
    });
  });

  it('blocks when the key or model is missing and fails on other errors', () => {
    expect(routineReport({ reply: 'notify' }, { status: 'setup', reply: MESSAGES.noProvider }).outcome).toBe('blocked');
    expect(routineReport({ reply: 'notify' }, { status: 'failed', reply: MESSAGES.noCredits }).outcome).toBe('failed');
  });
});

describe('skills in the agent', () => {
  it('appends the skill catalog to the instructions', async () => {
    const text = await agentInstructions('Base.');
    expect(text.startsWith('Base.\n\nSkills:')).toBe(true);
    expect(text).toContain('system.write_skill');
  });

  it('offers the skill tools to chat and voice, never to routines', async () => {
    expect((await agentTools()).map((t) => t.name)).toEqual(expect.arrayContaining(['skills.load', 'skills.create']));
    expect((await agentTools((t) => t.routineAction === true)).map((t) => t.name).filter((n) => n.startsWith('skills.'))).toEqual([]);
  });

  it('shows a skill read as a book chip with the skill name', () => {
    const skills = [{ id: 'user.mercado', name: 'Mercado' }];
    expect(voiceChip('skills.load', skills, { id: 'user.mercado' })).toEqual({ label: 'Leu a skill Mercado', kind: 'skill' });
    expect(voiceChip('skills.load', skills, { id: 'user.apagada' })).toEqual({ label: 'Leu a skill apagada', kind: 'skill' });
    expect(voiceChip('skills.create', skills, {})).toEqual({ label: 'Skills · Criar skill', kind: 'tool' });
  });
});
