import type { AssistantPart, ToolPart } from '@/agent/agent';
import type { Conversation, StoredMessage } from '../chatStore';
import { chatRows, filterConversations, formatDuration, groupConversations } from '../chatView';

const user = (id: number, text: string): StoredMessage => ({ id, role: 'user', status: 'done', createdAt: 0, parts: [{ type: 'text', text }] });

describe('chatRows with attachments', () => {
  const photo = { type: 'attachment' as const, kind: 'image' as const, uri: 'file:///a/cupom.jpg', name: 'cupom.jpg', mime: 'image/jpeg', size: 1000 };

  it('gives the user row its files, apart from the text', () => {
    const message: StoredMessage = { id: 1, role: 'user', status: 'done', createdAt: 0, parts: [photo, { type: 'text', text: 'o que é isso?' }] };
    const [row] = chatRows([message], null);
    expect(row).toMatchObject({ kind: 'user', text: 'o que é isso?', attachments: [{ name: 'cupom.jpg', kind: 'image' }] });
  });

  it('shows the files of the live turn before its reply arrives', () => {
    const { type: _type, ...file } = photo;
    const rows = chatRows([], { userText: '', attachments: [file], parts: [] });
    expect(rows[0]).toMatchObject({ kind: 'user', text: '', attachments: [{ name: 'cupom.jpg' }] });
  });
});

describe('chatRows', () => {
  it('splits a reply into bubbles and trail lines, in order', () => {
    const rows = chatRows(
      [
        user(1, 'registra 38 de padaria'),
        {
          id: 2,
          role: 'assistant',
          status: 'done',
          createdAt: 0,
          parts: [
            { type: 'tool', id: 'c1', name: 'finance.add', input: {}, state: 'done', output: 'Anotado.' },
            { type: 'text', text: 'Anotado.' },
          ],
        },
      ],
      null,
    );
    expect(rows.map((r) => r.kind)).toEqual(['user', 'trail', 'text']);
  });

  const call = (id: string, extra: Partial<ToolPart> = {}): ToolPart => ({ type: 'tool', id, name: 'finance.summary', input: {}, state: 'done', ...extra });
  const reply = (parts: AssistantPart[], status: StoredMessage['status'] = 'done'): StoredMessage => ({ id: 2, role: 'assistant', status, createdAt: 0, parts });

  it('folds calls in a row into one trail line, keyed by the first', () => {
    const rows = chatRows([reply([call('a'), call('b'), call('c'), { type: 'text', text: 'Pronto.' }])], null);
    expect(rows.map((r) => r.kind)).toEqual(['trail', 'text']);
    expect(rows[0]).toMatchObject({ key: 'm2-0-trail', steps: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  });

  it('starts a new trail after text in between', () => {
    const rows = chatRows([reply([call('a'), { type: 'text', text: 'Vou ver.' }, call('b'), { type: 'text', text: 'Pronto.' }])], null);
    expect(rows.map((r) => r.kind)).toEqual(['trail', 'text', 'trail', 'text']);
  });

  it('keeps a call that waits for approval on its own', () => {
    const rows = chatRows([reply([call('a'), call('b', { state: 'approval', approval: { id: 'x' } })], 'approval')], null);
    expect(rows.map((r) => r.kind)).toEqual(['trail', 'tool']);
    expect(rows[1]).toMatchObject({ approve: { messageId: 2 } });
  });

  it('puts a receipt below the reply for a call that changed something', () => {
    const undo = { tool: 'calendar.undo', input: { change: 1 }, label: 'Dentista, quinta, 15:00' };
    const rows = chatRows([reply([call('a', { name: 'calendar.add', undo }), { type: 'text', text: 'Marcado.' }])], null);
    expect(rows.map((r) => r.kind)).toEqual(['trail', 'text', 'receipt']);
    expect(rows[2]).toMatchObject({ tool: { id: 'a' }, undo: { messageId: 2 } });
  });

  it('shows a screen in place and leaves ui.show out of the trail', () => {
    const surface = { surfaceId: 's', catalogId: 'c', root: 'r', components: [] } as unknown as ToolPart['surface'];
    const rows = chatRows([reply([call('a', { surface }), call('b', { name: 'ui.show', surface })])], null);
    expect(rows.map((r) => r.kind)).toEqual(['trail', 'surface', 'surface']);
    expect(rows[0]).toMatchObject({ steps: [{ id: 'a' }] });
  });

  it('keeps the running calls in the thinking balloon, not in the chat', () => {
    const rows = chatRows([], { userText: 'oi', parts: [call('a'), call('b', { state: 'running' })] });
    expect(rows.map((r) => r.kind)).toEqual(['user', 'thinking']);
    expect(rows[1]).toMatchObject({ steps: [{ id: 'a' }, { id: 'b' }] });
    const writing = chatRows([], { userText: 'oi', parts: [call('a'), { type: 'text', text: 'Pro' }] });
    expect(writing.map((r) => r.kind)).toEqual(['user', 'trail', 'text']);
  });

  it('shows our errors as errors, with the settings button only for setup', () => {
    const rows = chatRows(
      [user(1, 'oi'), { id: 2, role: 'assistant', status: 'setup', createdAt: 0, parts: [{ type: 'text', text: 'Falta a chave.' }] }],
      null,
    );
    expect(rows.at(-1)).toEqual({ kind: 'error', key: 'm2-error', text: 'Falta a chave.', setup: true });
  });

  it('never shows the live turn twice while its stored copy reloads', () => {
    const stored: StoredMessage[] = [
      user(1, 'oi'),
      { id: 2, role: 'assistant', status: 'done', createdAt: 0, parts: [{ type: 'text', text: 'Oi.' }] },
      user(3, 'quanto gastei?'),
      { id: 4, role: 'assistant', status: 'streaming', createdAt: 0, parts: [] },
    ];
    const rows = chatRows(stored, { userText: 'quanto gastei?', parts: [{ type: 'text', text: 'R$ 842' }], fromMessageId: 3 });
    expect(rows.map((r) => r.kind)).toEqual(['user', 'text', 'user', 'text']);
    expect(rows.filter((r) => r.kind === 'user' && r.text === 'quanto gastei?')).toHaveLength(1);
  });

  it('shows thinking while waiting for the first text or after a tool, and marks stopped replies', () => {
    expect(chatRows([], { userText: 'oi', parts: [] }).map((r) => r.kind)).toEqual(['user', 'thinking']);
    const afterTool = chatRows([], { userText: 'oi', parts: [{ type: 'tool', id: 'c1', name: 'finance.summary', input: {}, state: 'done' }] });
    expect(afterTool.at(-1)?.kind).toBe('thinking');
    const stopped = chatRows([{ id: 2, role: 'assistant', status: 'cancelled', createdAt: 0, parts: [{ type: 'text', text: 'Primeira' }] }], null);
    expect(stopped.map((r) => r.kind)).toEqual(['text', 'stopped']);
  });
});

describe('formatDuration', () => {
  it('uses a comma and one decimal below ten seconds', () => {
    expect(formatDuration(240)).toBe('0,2 s');
    expect(formatDuration(12_400)).toBe('12 s');
  });
});

describe('groupConversations', () => {
  const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
  const conv = (id: number, updatedAt: number): Conversation => ({
    id,
    title: `c${id}`,
    titleStatus: 'done',
    origin: 'app',
    voiceSessionId: null,
    createdAt: updatedAt,
    updatedAt,
  });

  it('groups by last activity and leaves empty groups out', () => {
    const now = at(2026, 11, 27, 9);
    const groups = groupConversations([conv(1, at(2026, 11, 27, 8)), conv(2, at(2026, 11, 26, 23)), conv(3, at(2026, 10, 1))], now);
    expect(groups.map((g) => [g.title, g.items.map((c) => c.id)])).toEqual([
      ['Hoje', [1]],
      ['Ontem', [2]],
      ['Antes', [3]],
    ]);
  });
  it('keeps the Edji conversation first, whatever its last activity (ADR 0019)', () => {
    const now = at(2026, 11, 27, 9);
    const edji = { ...conv(9, at(2026, 10, 1)), origin: 'edji' as const };
    const groups = groupConversations([conv(1, at(2026, 11, 27, 8)), edji], now);
    expect(groups.map((g) => [g.title, g.items.map((c) => c.id)])).toEqual([
      ['Do Edji', [9]],
      ['Hoje', [1]],
    ]);
  });
});

describe('chatRows with screens (ADR 0016)', () => {
  const surface = { surfaceId: 's', catalogId: 'urn:edji:a2ui:catalog:1', components: [{ id: 'root', component: 'Divider' as const }] };
  const reply = (id: number, name: string): StoredMessage => ({
    id,
    role: 'assistant',
    status: 'done',
    createdAt: 0,
    parts: [{ type: 'tool', id: `c${id}`, name, input: {}, state: 'done', output: 'ok', surface }],
  });

  it('draws the screen under its call, or alone when the model drew it', () => {
    expect(chatRows([user(1, 'oi'), reply(2, 'nutrition.preview_food')], null).map((r) => r.kind)).toEqual(['user', 'trail', 'surface']);
    expect(chatRows([user(1, 'oi'), reply(2, 'ui.show')], null).map((r) => r.kind)).toEqual(['user', 'surface']);
  });

  it('lets only the newest finished reply answer a tap, and shows a tap as its label', () => {
    const tap: StoredMessage = { id: 3, role: 'user', status: 'done', createdAt: 0, parts: [{ type: 'action', surfaceId: 's', name: 'guardar', label: 'Guardar' }] };
    const rows = chatRows([user(1, 'oi'), reply(2, 'ui.show'), tap, reply(4, 'ui.show')], null);
    expect(rows.filter((r) => r.kind === 'surface').map((r) => r.kind === 'surface' && r.active)).toEqual([false, true]);
    expect(rows[2]).toMatchObject({ kind: 'user', text: 'Guardar' });
    const live = chatRows([user(1, 'oi'), reply(2, 'ui.show')], { userText: 'e agora?', parts: [] });
    expect(live.filter((r) => r.kind === 'surface').map((r) => r.kind === 'surface' && r.active)).toEqual([false]);
  });
});

describe('filterConversations', () => {
  const c = (id: number, title: string): Conversation => ({ id, title, titleStatus: 'done', origin: 'app', voiceSessionId: null, createdAt: 0, updatedAt: 0 });
  const all = [c(1, 'Almoço de hoje'), c(2, 'Tesouro IPCA+ 2035'), c(3, 'Ideias de jantar')];

  it('keeps everything for a blank query', () => {
    expect(filterConversations(all, '  ')).toEqual(all);
  });

  it('ignores accents and case and needs every word', () => {
    expect(filterConversations(all, 'ALMOCO').map((x) => x.id)).toEqual([1]);
    expect(filterConversations(all, 'de ho').map((x) => x.id)).toEqual([1]);
    expect(filterConversations(all, 'ideias almoço')).toEqual([]);
  });
});
