import { EdjiAssistant, type CalendarEvent } from '../../../modules/edji-assistant';
import { addDays, clock, dayKey, dayRange, longDay, parseDayKey } from '@/core/dates';
import type { Tool } from '@/core/plugin';

/** What the calendar tool needs from the device; the native module in the app, a fake in tests. */
export type CalendarBackend = Pick<NonNullable<typeof EdjiAssistant>, 'calendarEvents' | 'permissionStatus'>;

export const CALENDAR_REPLIES = {
  unavailable: 'A agenda só funciona no app Android do Edji.',
  noPermission: 'Falta permitir a Agenda. Abra Permissões e libere “Agenda”.',
  badDay: 'Data inválida. Use AAAA-MM-DD, ex.: 2026-12-04.',
  none: 'Nenhum evento na agenda nesse período.',
} as const;

/** At most a week at a time: enough for "this week", short enough to stay a small reply. */
export const MAX_DAYS = 7;
const MAX_EVENTS = 30;

/**
 * `calendar.events` (ADR 0019): the phone's calendar, read on the device.
 * Read only, so the morning brief can use it; the agent never changes the calendar.
 */
export function calendarTools(backend: () => CalendarBackend | null = () => EdjiAssistant, now: () => number = Date.now): Tool<any>[] {
  return [
    {
      name: 'calendar.events',
      label: 'Ver agenda',
      readOnly: true,
      description:
        'Lista os eventos da agenda do aparelho de um dia (padrão: hoje) ou de alguns dias seguidos, com horário, título e local. ' +
        `Só leitura, no aparelho. Até ${MAX_DAYS} dias.`,
      parameters: {
        type: 'object',
        properties: {
          day: { type: 'string', description: 'Primeiro dia, AAAA-MM-DD; padrão hoje' },
          days: { type: 'integer', description: `Quantos dias a partir dele, de 1 a ${MAX_DAYS}; padrão 1` },
        },
        required: [],
      },
      async run(params: { day?: unknown; days?: unknown }) {
        const b = backend();
        if (!b) return { ok: false, reply: CALENDAR_REPLIES.unavailable };
        const first = params.day === undefined || params.day === null || params.day === '' ? dayKey(now()) : params.day;
        if (!parseDayKey(first)) return { ok: false, reply: CALENDAR_REPLIES.badDay };
        const days = typeof params.days === 'number' && Number.isInteger(params.days) ? Math.min(Math.max(params.days, 1), MAX_DAYS) : 1;
        const start = dayRange(first as string)![0];
        const end = dayRange(addDays(first as string, days - 1))![1];
        if (b.permissionStatus(['calendar']).calendar !== 'granted') return { ok: false, reply: CALENDAR_REPLIES.noPermission };
        const events = await b.calendarEvents(start, end);
        if (events.length === 0) return { ok: true, reply: CALENDAR_REPLIES.none };
        return { ok: true, reply: describeEvents(events.slice(0, MAX_EVENTS), days > 1) };
      },
    },
  ];
}

/** One line per event: "10:00–11:00 · Planejamento · Sala 2", by day when there are several. */
export function describeEvents(events: CalendarEvent[], byDay: boolean): string {
  const lines: string[] = [];
  let lastDay = '';
  for (const e of events) {
    const key = dayKey(e.begin);
    if (byDay && key !== lastDay) {
      lines.push(`${longDay(key)}:`);
      lastDay = key;
    }
    const when = e.allDay ? 'dia inteiro' : `${clock(e.begin)}–${clock(e.end)}`;
    lines.push([when, e.title, e.location].filter(Boolean).join(' · '));
  }
  return lines.join('\n');
}
