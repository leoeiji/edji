import type { CalendarEvent } from '../../../../modules/edji-assistant';
import { CALENDAR_REPLIES, calendarTools, describeEvents, type CalendarBackend } from '../tools';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const event = (id: number, title: string, d: number, h: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id,
  title,
  begin: at(d, h),
  end: at(d, h + 1),
  allDay: false,
  location: null,
  ...extra,
});

function setup(events: CalendarEvent[], granted = true) {
  const backend: CalendarBackend = {
    calendarEvents: jest.fn(async () => events),
    permissionStatus: jest.fn(() => ({ calendar: granted ? 'granted' : 'denied' }) as never),
  };
  const [tool] = calendarTools(() => backend, () => at(4, 8));
  return { tool, backend };
}

describe('calendar.events', () => {
  it('reads today by default, as reading-only, and lists time, title and place', async () => {
    const { tool, backend } = setup([event(1, 'Planejamento', 4, 10, { location: 'Sala 2' })]);
    expect(tool.readOnly).toBe(true);
    const r = await tool.run({}, {} as never);
    expect(backend.calendarEvents).toHaveBeenCalledWith(at(4, 0), at(5, 0));
    expect(r).toEqual({ ok: true, reply: '10:00–11:00 · Planejamento · Sala 2' });
  });

  it('asks for the permission instead of answering an empty calendar', async () => {
    const { tool } = setup([], false);
    expect(await tool.run({}, {} as never)).toEqual({ ok: false, reply: CALENDAR_REPLIES.noPermission });
  });

  it('rejects a malformed day and caps the span at a week', async () => {
    const { tool, backend } = setup([]);
    expect(await tool.run({ day: 'amanhã' }, {} as never)).toEqual({ ok: false, reply: CALENDAR_REPLIES.badDay });
    await tool.run({ day: '2026-12-04', days: 30 }, {} as never);
    expect(backend.calendarEvents).toHaveBeenCalledWith(at(4, 0), at(11, 0));
  });

  it('groups several days and marks all-day events', () => {
    const text = describeEvents([event(1, 'Feriado', 4, 0, { allDay: true }), event(2, 'Dentista', 5, 9)], true);
    expect(text.split('\n')).toEqual([expect.stringContaining('4'), 'dia inteiro · Feriado', expect.stringContaining('5'), '09:00–10:00 · Dentista']);
  });
});
