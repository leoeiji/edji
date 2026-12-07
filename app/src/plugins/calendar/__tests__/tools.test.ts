import type { CalendarEvent, DeviceCalendar } from '../../../../modules/edji-assistant';
import { applyMigrations } from '@/core/db';
import type { PluginContext, Tool } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import { CALENDAR_MIGRATIONS, UNDO_TTL_MS } from '../store';
import { CALENDAR_REPLIES, allDayBounds, calendarTools, describeEvents, eventDay, freeSlots, nativeMessage, parseRef, type CalendarBackend } from '../tools';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const event = (id: number, title: string, d: number, h: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id,
  title,
  begin: at(d, h),
  end: at(d, h + 1),
  allDay: false,
  location: null,
  calendarId: 1,
  calendarName: 'Pessoal',
  recurring: false,
  organizer: true,
  guests: 0,
  writable: true,
  ...extra,
});

const CALENDARS: DeviceCalendar[] = [
  { id: 9, name: 'Feriados no Brasil', account: 'Conta Google', writable: false, primary: false },
  { id: 2, name: 'Trabalho', account: 'Conta Google', writable: true, primary: false },
  { id: 1, name: 'Pessoal', account: 'Conta Google', writable: true, primary: true },
];

/** A fake phone calendar: events by id, with the native calls the tools make. */
function fakeCalendar(initial: CalendarEvent[], granted = true) {
  const events = new Map(initial.map((e) => [e.id, { ...e }]));
  let nextId = 100;
  const calls: string[] = [];
  const backend: CalendarBackend = {
    permissionStatus: jest.fn(() => ({ calendar: granted ? 'granted' : 'denied' }) as never),
    calendarEvents: jest.fn(async (from: number, to: number) => [...events.values()].filter((e) => e.end > from && e.begin < to).sort((a, b) => a.begin - b.begin)),
    calendarInstance: jest.fn(async (id: number, begin: number) => {
      const e = events.get(id);
      return e && e.begin === begin ? { ...e } : null;
    }),
    calendarList: jest.fn(async () => CALENDARS),
    calendarInsert: jest.fn(async (calendarId, title, begin, end, allDay, location, _rrule) => {
      const id = nextId++;
      const name = CALENDARS.find((c) => c.id === calendarId)?.name ?? '';
      events.set(id, event(id, title, 1, 0, { begin, end, allDay, location, calendarId: calendarId ?? 1, calendarName: name }));
      calls.push(`insert ${id}`);
      return id;
    }),
    calendarSnapshot: jest.fn(async (id: number) => JSON.stringify(events.get(id))),
    calendarRestore: jest.fn(async (snapshot: string) => {
      const id = nextId++;
      events.set(id, { ...(JSON.parse(snapshot) as CalendarEvent), id });
      calls.push(`restore ${id}`);
      return id;
    }),
    calendarMove: jest.fn(async (id: number, _instance: number, begin: number, end: number, onlyThis: boolean) => {
      calls.push(`move ${id} ${onlyThis ? 'this' : 'all'}`);
      events.set(id, { ...events.get(id)!, begin, end });
      return onlyThis ? 555 : null;
    }),
    calendarCancel: jest.fn(async (id: number, _instance: number, onlyThis: boolean) => {
      calls.push(`cancel ${id} ${onlyThis ? 'this' : 'all'}`);
      events.delete(id);
      return onlyThis ? 556 : null;
    }),
    calendarDelete: jest.fn(async (id: number) => {
      calls.push(`delete ${id}`);
      events.delete(id);
    }),
    calendarRevert: jest.fn(async (id: number, snapshot: string) => {
      calls.push(`revert ${id}`);
      const before = JSON.parse(snapshot) as CalendarEvent;
      events.set(id, { ...events.get(id)!, begin: before.begin, end: before.end });
    }),
    calendarRevertException: jest.fn(async (exceptionId: number) => {
      calls.push(`revert exception ${exceptionId}`);
    }),
  };
  return { backend, events, calls };
}

let clock = at(4, 8);

async function setup(initial: CalendarEvent[] = [], granted = true) {
  const db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, 'calendar', CALENDAR_MIGRATIONS);
  const fake = fakeCalendar(initial, granted);
  clock = at(4, 8);
  const tools = calendarTools(() => fake.backend, () => clock);
  const ctx = { db, notifyChanged: () => {}, enabledTools: async () => [] } as PluginContext;
  const tool = (name: string): Tool<any> => tools.find((t) => t.name === `calendar.${name}`)!;
  const run = (name: string, params: Record<string, unknown>) => tool(name).run(params, ctx);
  return { ...fake, tool, run, ctx, db };
}

describe('calendar.events', () => {
  it('reads today by default, as reading-only, and lists time, title, place, calendar and the id', async () => {
    const { run, tool, backend } = await setup([event(1, 'Planejamento', 4, 10, { location: 'Sala 2', guests: 4 })]);
    expect(tool('events').readOnly).toBe(true);
    const r = await run('events', {});
    expect(backend.calendarEvents).toHaveBeenCalledWith(at(4, 0), at(5, 0));
    expect(r).toEqual({ ok: true, reply: `10:00–11:00 · Planejamento · Sala 2 · Pessoal · 4 convidados [id 1@${at(4, 10)}]` });
  });

  it('asks for the permission instead of answering an empty calendar', async () => {
    const { run } = await setup([], false);
    expect(await run('events', {})).toEqual({ ok: false, reply: CALENDAR_REPLIES.noPermission });
  });

  it('rejects a malformed day and caps the span at a week', async () => {
    const { run, backend } = await setup();
    expect(await run('events', { day: 'amanhã' })).toEqual({ ok: false, reply: CALENDAR_REPLIES.badDay });
    await run('events', { day: '2026-12-04', days: 30 });
    expect(backend.calendarEvents).toHaveBeenCalledWith(at(4, 0), at(11, 0));
  });

  it('groups several days, marks all-day events on their own day and read-only calendars', () => {
    const holiday = event(1, 'Feriado', 4, 0, { allDay: true, writable: false, calendarName: '', ...boundsOf('2026-12-05') });
    const text = describeEvents([holiday, event(2, 'Dentista', 5, 9, { recurring: true })], true);
    expect(text.split('\n')).toEqual([
      expect.stringContaining('05/12/2026'),
      expect.stringMatching(/^dia inteiro · Feriado · só leitura \[id 1@\d+\]$/),
      expect.stringMatching(/^09:00–10:00 · Dentista · Pessoal · repete \[id 2@\d+\]$/),
    ]);
  });
});

function boundsOf(day: string) {
  const [begin, end] = allDayBounds(day)!;
  return { begin, end };
}

describe('dates and ids', () => {
  it('puts all-day events at UTC midnight and reads them back on the same local day', () => {
    const [begin, end] = allDayBounds('2026-12-11')!;
    expect(begin).toBe(Date.UTC(2026, 11, 11));
    expect(end).toBe(Date.UTC(2026, 11, 12));
    expect(eventDay({ begin, allDay: true })).toBe('2026-12-11');
    expect(allDayBounds('2026-12-12', '2026-12-11')).toBeNull();
  });

  it('parses the id with or without its brackets', () => {
    expect(parseRef('12@1796947200000')).toEqual({ id: 12, begin: 1796947200000 });
    expect(parseRef('[id 12@1796947200000]')).toEqual({ id: 12, begin: 1796947200000 });
    expect(parseRef('dentista')).toBeNull();
    expect(parseRef(12)).toBeNull();
  });
});

describe('calendar.search', () => {
  it('finds by title or place without accents, over 90 days, and is read only', async () => {
    const { run, tool, backend } = await setup([event(1, 'Consulta no dentista', 20, 14), event(2, 'Almoço', 21, 12, { location: 'Clínica São José' }), event(3, 'Treino', 22, 7)]);
    expect(tool('search').readOnly).toBe(true);
    const r = await run('search', { text: 'Clinica' });
    expect(r.reply).toContain('Almoço');
    expect(r.reply).not.toContain('Treino');
    expect(backend.calendarEvents).toHaveBeenCalledWith(clock, clock + 90 * 86_400_000, 500);
    expect((await run('search', { text: 'DENTISTA' })).reply).toContain('Consulta no dentista');
    expect(await run('search', { text: 'reunião' })).toEqual({ ok: true, reply: CALENDAR_REPLIES.noMatch });
  });
});

describe('calendar.calendars', () => {
  it('lists the calendars with the default one and never an address', async () => {
    const { run } = await setup();
    const r = await run('calendars', {});
    expect(r.reply.split('\n')).toEqual([
      'Feriados no Brasil · Conta Google · só leitura',
      'Trabalho · Conta Google',
      'Pessoal · Conta Google · padrão para eventos novos',
    ]);
    expect(r.reply).not.toContain('@');
  });
});

describe('calendar.free', () => {
  it('finds the gaps between timed events; all-day events take no time', () => {
    const events = [event(1, 'A', 4, 9), event(2, 'B', 4, 9, { begin: at(4, 9, 30), end: at(4, 11) }), event(3, 'Dia', 4, 0, { allDay: true, begin: at(4, 0), end: at(5, 0) })];
    expect(freeSlots(events, at(4, 8), at(4, 13), 30 * 60_000)).toEqual([
      [at(4, 8), at(4, 9)],
      [at(4, 11), at(4, 13)],
    ]);
    expect(freeSlots(events, at(4, 8), at(4, 13), 3 * 60 * 60_000)).toEqual([]);
  });

  it('answers the free hours of a day, from now on today', async () => {
    const { run } = await setup([event(1, 'Planejamento', 4, 10), event(2, 'Almoço', 4, 12, { end: at(4, 14) })]);
    const r = await run('free', { from: '08:00', to: '18:00', minutes: 60 });
    expect(r.reply).toMatch(/: 08:00–10:00, 11:00–12:00, 14:00–18:00$/);
    expect(await run('free', { from: '18:00', to: '08:00' })).toEqual({ ok: false, reply: expect.stringContaining('Horário inválido') });
  });
});

describe('calendar.add', () => {
  it('writes straight to the default calendar, an hour long, and leaves an undo', async () => {
    const { run, events, backend } = await setup();
    const r = await run('add', { title: 'Dentista', start: '2026-12-11T14:00' });
    expect(r.ok).toBe(true);
    expect(backend.calendarInsert).toHaveBeenCalledWith(1, 'Dentista', at(11, 14), at(11, 15), false, null, null);
    expect(r.reply).toBe('Marcado: Dentista, Sexta, 11 de dez, 14:00–15:00, na agenda Pessoal. (mudança 1; dá para desfazer em 24 h)');
    expect(r.undo).toEqual({ tool: 'calendar.undo', input: { change: 1 }, label: 'Dentista, Sexta, 11 de dez, 14:00–15:00', until: clock + UNDO_TTL_MS });
    expect(events.size).toBe(1);
  });

  it('passes an RRULE for a repeating event and says so in the reply', async () => {
    const { run, backend } = await setup();
    const r = await run('add', { title: 'Academia', start: '2026-12-14T07:00', repeat: { freq: 'weekly', days: ['MO', 'WE'], count: 10 } });
    expect(r.ok).toBe(true);
    expect(backend.calendarInsert).toHaveBeenCalledWith(1, 'Academia', at(14, 7), at(14, 8), false, null, 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10');
    expect(r.reply).toContain('repete toda semana (segunda, quarta), 10 vezes');
  });

  it('refuses an invalid repeat without touching the calendar', async () => {
    const { run, backend } = await setup();
    const r = await run('add', { title: 'X', start: '2026-12-14T07:00', repeat: { freq: 'weekly', until: '2026-12-31', count: 3 } });
    expect(r).toEqual({ ok: false, reply: expect.stringContaining('until ou count') });
    expect(backend.calendarInsert).not.toHaveBeenCalled();
  });

  it('marks a whole day from a bare date, in the calendar the person names', async () => {
    const { run, backend } = await setup();
    const r = await run('add', { title: 'Viagem', start: '2026-12-11', end: '2026-12-13', calendar: 'trabalho' });
    expect(backend.calendarInsert).toHaveBeenCalledWith(2, 'Viagem', Date.UTC(2026, 11, 11), Date.UTC(2026, 11, 14), true, null, null);
    expect(r.reply).toContain('dia inteiro, na agenda Trabalho');
  });

  it('refuses a calendar that is unknown or read only, a bad start and an end before the start', async () => {
    const { run, backend } = await setup();
    expect((await run('add', { title: 'X', start: '2026-12-11T14:00', calendar: 'Feriados no Brasil' })).reply).toContain('Agendas que aceitam eventos: Trabalho, Pessoal');
    expect(await run('add', { title: 'X', start: 'sexta 14h' })).toEqual({ ok: false, reply: CALENDAR_REPLIES.badStart });
    expect(await run('add', { title: 'X', start: '2026-12-11T14:00', end: '2026-12-11T13:00' })).toEqual({ ok: false, reply: CALENDAR_REPLIES.badEnd });
    expect(await run('add', { title: ' ', start: '2026-12-11T14:00' })).toEqual({ ok: false, reply: CALENDAR_REPLIES.noTitle });
    expect(backend.calendarInsert).not.toHaveBeenCalled();
  });

  it('relays the calendar’s own refusal, unwrapped from the native module’s rejection', async () => {
    const { run, backend } = await setup();
    const rejected = new Error(
      "Call to function 'EdjiAssistant.calendarInsert' has been rejected.\n→ Caused by: java.lang.IllegalStateException: Falta permitir editar a Agenda.",
    );
    (backend.calendarInsert as jest.Mock).mockRejectedValueOnce(rejected);
    expect(await run('add', { title: 'Dentista', start: '2026-12-11T14:00' })).toEqual({ ok: false, reply: 'Falta permitir editar a Agenda.' });
  });

  it('reads the native message from plain and wrapped errors, and falls back on anything else', () => {
    expect(nativeMessage(new Error('Evento não encontrado.'))).toBe('Evento não encontrado.');
    expect(nativeMessage(new Error('Rejected.\n→ Caused by: Wrapper.\n→ Caused by: kotlin.IllegalStateException: Evento não encontrado.'))).toBe('Evento não encontrado.');
    expect(nativeMessage(new Error(''))).toBeNull();
    expect(nativeMessage({})).toBeNull();
  });
});

describe('calendar.move and calendar.cancel', () => {
  it('keeps the length when moving and takes a snapshot first', async () => {
    const { run, backend, events } = await setup([event(1, 'Planejamento', 7, 9, { end: at(7, 10, 30) })]);
    const r = await run('move', { event: `1@${at(7, 9)}`, start: '2026-12-07T16:00' });
    expect(backend.calendarSnapshot).toHaveBeenCalledWith(1);
    expect(backend.calendarMove).toHaveBeenCalledWith(1, at(7, 9), at(7, 16), at(7, 17, 30), false);
    expect(r.reply).toBe('Mudado: Planejamento, Segunda, 7 de dez, 16:00–17:30. (mudança 1; dá para desfazer em 24 h)');
    expect(events.get(1)!.begin).toBe(at(7, 16));
  });

  it('changes only that date of a repeating event unless asked for the series', async () => {
    const { run, calls } = await setup([event(1, 'Treino', 9, 7, { recurring: true }), event(2, 'Aula', 10, 19, { recurring: true })]);
    expect((await run('move', { event: `1@${at(9, 7)}`, start: '2026-12-09T08:00' })).reply).toContain('Mudado (só essa data)');
    expect((await run('cancel', { event: `2@${at(10, 19)}`, scope: 'all' })).reply).toContain('Cancelado (a série toda)');
    expect(calls).toEqual(['move 1 this', 'cancel 2 all']);
  });

  it('refuses an id that is malformed, gone or in a read-only calendar', async () => {
    const { run } = await setup([event(1, 'Feriado', 8, 0, { writable: false })]);
    expect(await run('cancel', { event: 'dentista' })).toEqual({ ok: false, reply: CALENDAR_REPLIES.badRef });
    expect(await run('cancel', { event: `1@${at(8, 9)}` })).toEqual({ ok: false, reply: CALENDAR_REPLIES.gone });
    expect(await run('cancel', { event: `1@${at(8, 0)}` })).toEqual({ ok: false, reply: CALENDAR_REPLIES.readOnly });
  });

  it('asks first only for an event the person organizes, with guests', async () => {
    const { tool, ctx } = await setup([
      event(1, 'Planejamento', 7, 9, { guests: 4, organizer: true }),
      event(2, 'Reunião do chefe', 7, 11, { guests: 6, organizer: false }),
      event(3, 'Dentista', 7, 14),
    ]);
    for (const name of ['move', 'cancel']) {
      const ask = tool(name).needsApproval!;
      expect(await ask({ event: `1@${at(7, 9)}` }, ctx)).toBe(true);
      expect(await ask({ event: `2@${at(7, 11)}` }, ctx)).toBe(false);
      expect(await ask({ event: `3@${at(7, 14)}` }, ctx)).toBe(false);
      expect(await ask({ event: 'lixo' }, ctx)).toBe(false);
    }
    expect(tool('add').needsApproval).toBeUndefined();
  });
});

describe('calendar.undo', () => {
  it('takes back an add, a move and a cancel, newest first', async () => {
    const { run, events, calls } = await setup([event(1, 'Planejamento', 7, 9), event(2, 'Dentista', 8, 14)]);
    await run('add', { title: 'Jantar', start: '2026-12-11T20:00' });
    await run('move', { event: `1@${at(7, 9)}`, start: '2026-12-07T16:00' });
    await run('cancel', { event: `2@${at(8, 14)}` });

    expect(await run('undo', {})).toEqual({ ok: true, reply: 'De volta à agenda: Dentista, Terça, 8 de dez, 14:00–15:00.' });
    expect(await run('undo', {})).toEqual({ ok: true, reply: 'De volta ao horário de antes: Planejamento, Segunda, 7 de dez, 09:00–10:00.' });
    expect(events.get(1)!.begin).toBe(at(7, 9));
    expect(await run('undo', { change: 1 })).toEqual({ ok: true, reply: 'Desmarcado: Jantar, Sexta, 11 de dez, 20:00–21:00.' });
    expect(calls.slice(-3)).toEqual(['restore 101', 'revert 1', 'delete 100']);
    expect([...events.values()].map((e) => e.title).sort()).toEqual(['Dentista', 'Planejamento']);
  });

  it('puts back only that date of a series by reverting its exception', async () => {
    const { run, calls } = await setup([event(1, 'Treino', 9, 7, { recurring: true })]);
    await run('cancel', { event: `1@${at(9, 7)}` });
    await run('undo', {});
    expect(calls).toEqual(['cancel 1 this', 'revert exception 556']);
  });

  it('runs once, and not after 24 hours', async () => {
    const { run } = await setup();
    await run('add', { title: 'Jantar', start: '2026-12-11T20:00' });
    expect((await run('undo', { change: 1 })).ok).toBe(true);
    // Taken back already (by voice, say): what the person asked for, so not a failure.
    expect(await run('undo', { change: 1 })).toEqual({ ok: true, reply: CALENDAR_REPLIES.alreadyUndone });
    expect(await run('undo', {})).toEqual({ ok: false, reply: CALENDAR_REPLIES.nothingToUndo });

    await run('add', { title: 'Cinema', start: '2026-12-12T20:00' });
    clock += UNDO_TTL_MS + 1;
    expect(await run('undo', { change: 2 })).toEqual({ ok: false, reply: CALENDAR_REPLIES.nothingToUndo });
  });

  it('can be tried again when putting the change back fails', async () => {
    const { run, backend } = await setup();
    await run('add', { title: 'Jantar', start: '2026-12-11T20:00' });
    (backend.calendarDelete as jest.Mock).mockRejectedValueOnce(new Error('Evento não encontrado.'));
    expect(await run('undo', {})).toEqual({ ok: false, reply: 'Evento não encontrado.' });
    expect((await run('undo', {})).ok).toBe(true);
  });
});

describe('what reaches unattended turns', () => {
  it('keeps writes out of proactive turns and routines: only reads are readOnly, nothing is a routine action', async () => {
    const { tool } = await setup();
    const names = ['events', 'search', 'calendars', 'free', 'add', 'move', 'cancel', 'undo'];
    expect(names.filter((n) => tool(n).readOnly)).toEqual(['events', 'search', 'calendars', 'free']);
    expect(names.filter((n) => tool(n).routineAction)).toEqual([]);
  });
});
