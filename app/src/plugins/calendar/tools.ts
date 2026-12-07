import { EdjiAssistant, type CalendarEvent, type DeviceCalendar } from '../../../modules/edji-assistant';
import { DAY_MS, addDays, clock, dayKey, dayRange, longDay, parseDayKey, parseOccurredAt, shortDay } from '@/core/dates';
import type { PluginContext, Tool, ToolResult } from '@/core/plugin';
import { buildRrule, type Repeat } from './recurrence';
import { UNDO_TTL_MS, clearUndone, findChange, markUndone, recordChange, type CalendarChange } from './store';

/** What the calendar tools need from the device; the native module in the app, a fake in tests. */
export type CalendarBackend = Pick<
  NonNullable<typeof EdjiAssistant>,
  | 'calendarEvents'
  | 'permissionStatus'
  | 'calendarInstance'
  | 'calendarList'
  | 'calendarInsert'
  | 'calendarSnapshot'
  | 'calendarRestore'
  | 'calendarMove'
  | 'calendarCancel'
  | 'calendarDelete'
  | 'calendarRevert'
  | 'calendarRevertException'
>;

export const CALENDAR_REPLIES = {
  unavailable: 'A agenda só funciona no app Android do Edji.',
  noPermission: 'Falta permitir a Agenda. Abra Permissões e libere “Agenda”.',
  badDay: 'Data inválida. Use AAAA-MM-DD, ex.: 2026-12-04.',
  badStart: 'Início inválido. Use AAAA-MM-DDTHH:MM (ex.: 2026-12-11T14:00), ou só a data para o dia inteiro.',
  badEnd: 'O fim precisa vir depois do início.',
  badRef: 'Evento inválido. Use o id que aparece entre colchetes no calendar__events ou no calendar__search.',
  gone: 'Esse evento não está mais na agenda. Leia a agenda de novo.',
  readOnly: 'Essa agenda é só leitura; não dá para mudar esse evento.',
  noTitle: 'Falta o título do evento.',
  noText: 'Falta o que procurar.',
  none: 'Nenhum evento na agenda nesse período.',
  noMatch: 'Nada na agenda com esse nome nesse período.',
  noCalendars: 'Nenhuma agenda visível no aparelho.',
  noFree: 'Nenhum horário livre nesse período.',
  nothingToUndo: 'Nada para desfazer nas últimas 24 horas.',
  alreadyUndone: 'Isso já foi desfeito.',
  failed: 'A agenda não aceitou a mudança.',
} as const;

/** At most a week at a time: enough for "this week", short enough to stay a small reply. */
export const MAX_DAYS = 7;
/** How far a search looks, forward (or back with `past`). */
export const SEARCH_DAYS = 90;
const MAX_EVENTS = 30;
const MAX_SEARCH_RESULTS = 20;
const SEARCH_READ = 500;
const DEFAULT_MINUTES = 60;

const ACCENTS: Record<string, string> = { á: 'a', à: 'a', â: 'a', ã: 'a', ä: 'a', é: 'e', ê: 'e', è: 'e', í: 'i', î: 'i', ó: 'o', ô: 'o', õ: 'o', ö: 'o', ú: 'u', ü: 'u', ç: 'c', ñ: 'n' };

/** Lowercase without accents, without `normalize` (Hermes may lack it). */
export function fold(value: string): string {
  return value.toLowerCase().replace(/[áàâãäéêèíîóôõöúüçñ]/g, (c) => ACCENTS[c] ?? c).trim();
}

/** `12@1796947200000`: an event and the begin of one of its instances, as the agent passes it back. */
export function eventRef(e: Pick<CalendarEvent, 'id' | 'begin'>): string {
  return `${e.id}@${e.begin}`;
}

export function parseRef(value: unknown): { id: number; begin: number } | null {
  const m = typeof value === 'string' ? value.trim().replace(/^\[?(?:id\s+)?/, '').replace(/\]$/, '').match(/^(\d+)@(\d+)$/) : null;
  if (!m) return null;
  const id = Number(m[1]);
  return id > 0 ? { id, begin: Number(m[2]) } : null;
}

/** The local day an event falls on. All-day events are stored at UTC midnight, which west of Greenwich is the evening before. */
export function eventDay(e: Pick<CalendarEvent, 'begin' | 'allDay'>): string {
  if (!e.allDay) return dayKey(e.begin);
  const d = new Date(e.begin);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** "Sexta, 11 de dez, 14:00–15:00", or "Sexta, 11 de dez, dia inteiro". */
export function whenText(e: Pick<CalendarEvent, 'begin' | 'end' | 'allDay'>): string {
  return `${shortDay(eventDay(e))}, ${e.allDay ? 'dia inteiro' : `${clock(e.begin)}–${clock(e.end)}`}`;
}

/** What names a change on its card and in the undo: "Dentista, Sexta, 11 de dez, 14:00–15:00". */
export function changeLabel(title: string, e: Pick<CalendarEvent, 'begin' | 'end' | 'allDay'>): string {
  return `${title}, ${whenText(e)}`;
}

/**
 * One line per event: "10:00–11:00 · Planejamento · Sala 2 · Trabalho · 4
 * convidados [id 12@…]", by day when there are several. The id is what the
 * write tools take; guests are a count, never who.
 */
export function describeEvents(events: CalendarEvent[], byDay: boolean): string {
  const lines: string[] = [];
  let lastDay = '';
  for (const e of events) {
    const key = eventDay(e);
    if (byDay && key !== lastDay) {
      lines.push(`${longDay(key)}:`);
      lastDay = key;
    }
    const when = e.allDay ? 'dia inteiro' : `${clock(e.begin)}–${clock(e.end)}`;
    const extra = [
      e.calendarName || null,
      e.recurring ? 'repete' : null,
      e.guests > 0 ? `${e.guests} ${e.guests === 1 ? 'convidado' : 'convidados'}` : null,
      e.writable ? null : 'só leitura',
    ];
    lines.push(`${[when, e.title, e.location, ...extra].filter(Boolean).join(' · ')} [id ${eventRef(e)}]`);
  }
  return lines.join('\n');
}

/**
 * Free stretches of at least [minMs] between [from] and [to], around the
 * timed events (all-day ones don't take time). Events may overlap and spill
 * past the window.
 */
export function freeSlots(events: Pick<CalendarEvent, 'begin' | 'end' | 'allDay'>[], from: number, to: number, minMs: number): [number, number][] {
  const busy = events.filter((e) => !e.allDay && e.end > from && e.begin < to).sort((a, b) => a.begin - b.begin);
  const out: [number, number][] = [];
  let cursor = from;
  for (const e of busy) {
    if (e.begin - cursor >= minMs) out.push([cursor, e.begin]);
    cursor = Math.max(cursor, e.end);
  }
  if (to - cursor >= minMs) out.push([cursor, to]);
  return out;
}

/** `HH:MM` → minutes of the day, or null. */
function minutesOf(value: unknown, fallback: number): number | null {
  if (value === undefined || value === null || value === '') return fallback;
  const m = typeof value === 'string' ? value.trim().match(/^(\d{1,2}):(\d{2})$/) : null;
  if (!m || Number(m[1]) > 24 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) ? Math.min(Math.max(value, min), max) : fallback;
}

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * The native side's own Portuguese message. Expo wraps a Kotlin throw as
 * "Call to function '…' has been rejected.\n→ Caused by: java.lang.IllegalStateException: Evento não encontrado.":
 * the text after the last "Caused by", without the exception's class.
 */
export function nativeMessage(e: unknown): string | null {
  const raw = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const cause = raw.split('Caused by:').at(-1) ?? '';
  const message = cause.replace(/^\s*(?:[\w$]+\.)*[\w$]*(?:Exception|Error):\s*/, '').split('\n')[0].trim();
  return message && message.length < 120 ? message : null;
}

function failure(e: unknown): ToolResult {
  return { ok: false, reply: nativeMessage(e) ?? CALENDAR_REPLIES.failed };
}

/** UTC midnight of [day] and of the day after [lastDay]: how the provider stores all-day events. */
export function allDayBounds(day: string, lastDay = day): [number, number] | null {
  const a = parseDayKey(day);
  const b = parseDayKey(lastDay);
  if (!a || !b) return null;
  const begin = Date.UTC(a[0], a[1] - 1, a[2]);
  const end = Date.UTC(b[0], b[1] - 1, b[2] + 1);
  return end > begin ? [begin, end] : null;
}

/**
 * The phone's calendar, read on the device (ADR 0019), and written through
 * Android's calendar provider (ADR 0020): add, move and cancel go straight in,
 * and each change can be taken back for 24 h (`calendar.undo`, the chat's
 * "Desfazer"). Moving or cancelling an event the person organizes, with
 * guests, waits for their approval first: the account emails every guest and
 * no undo takes that back. Reads are `readOnly`; writes are never routine
 * actions, so a notification's text or a proactive turn never changes the
 * calendar.
 */
export function calendarTools(backend: () => CalendarBackend | null = () => EdjiAssistant, now: () => number = Date.now): Tool<any>[] {
  /** The backend, or the reply that stops the tool. */
  function ready(): { b: CalendarBackend } | { stop: ToolResult } {
    const b = backend();
    if (!b) return { stop: { ok: false, reply: CALENDAR_REPLIES.unavailable } };
    if (b.permissionStatus(['calendar']).calendar !== 'granted') return { stop: { ok: false, reply: CALENDAR_REPLIES.noPermission } };
    return { b };
  }

  /** The instance [ref] points to, or the reply that stops the tool. */
  async function instanceOf(b: CalendarBackend, ref: unknown): Promise<{ e: CalendarEvent } | { stop: ToolResult }> {
    const r = parseRef(ref);
    if (!r) return { stop: { ok: false, reply: CALENDAR_REPLIES.badRef } };
    const e = await b.calendarInstance(r.id, r.begin);
    if (!e) return { stop: { ok: false, reply: CALENDAR_REPLIES.gone } };
    if (!e.writable) return { stop: { ok: false, reply: CALENDAR_REPLIES.readOnly } };
    return { e };
  }

  /** Moving or cancelling an event the person organizes, with guests, asks first (ADR 0020). */
  async function asksFirst(params: { event?: unknown }): Promise<boolean> {
    const b = backend();
    const r = parseRef(params.event);
    if (!b || !r || b.permissionStatus(['calendar']).calendar !== 'granted') return false;
    const e = await b.calendarInstance(r.id, r.begin);
    return Boolean(e && e.organizer && e.guests > 0);
  }

  const undoOf = (change: number, label: string) => ({ tool: 'calendar.undo', input: { change }, label, until: now() + UNDO_TTL_MS });
  const onlyThis = (scope: unknown) => scope !== 'all';

  return [
    {
      name: 'calendar.events',
      doing: 'Olhando a agenda',
      label: 'Ver agenda',
      readOnly: true,
      description:
        'Lista os eventos da agenda do aparelho de um dia (padrão: hoje) ou de alguns dias seguidos, com horário, título, local, agenda e um id entre colchetes. ' +
        `Use o id para mudar ou cancelar um evento. Só leitura, no aparelho. Até ${MAX_DAYS} dias.`,
      parameters: {
        type: 'object',
        properties: {
          day: { type: 'string', description: 'Primeiro dia, AAAA-MM-DD; padrão hoje' },
          days: { type: 'integer', description: `Quantos dias a partir dele, de 1 a ${MAX_DAYS}; padrão 1` },
        },
        required: [],
      },
      async run(params: { day?: unknown; days?: unknown }) {
        const first = params.day === undefined || params.day === null || params.day === '' ? dayKey(now()) : params.day;
        if (!parseDayKey(first)) return { ok: false, reply: CALENDAR_REPLIES.badDay };
        const r = ready();
        if ('stop' in r) return r.stop;
        const days = intIn(params.days, 1, MAX_DAYS, 1);
        const start = dayRange(first as string)![0];
        const end = dayRange(addDays(first as string, days - 1))![1];
        const events = await r.b.calendarEvents(start, end);
        if (events.length === 0) return { ok: true, reply: CALENDAR_REPLIES.none };
        return { ok: true, reply: describeEvents(events.slice(0, MAX_EVENTS), days > 1) };
      },
    },
    {
      name: 'calendar.search',
      doing: 'Procurando na agenda',
      label: 'Procurar na agenda',
      readOnly: true,
      description:
        `Procura eventos pelo título ou local, de hoje até ${SEARCH_DAYS} dias à frente (ou para trás, com past). ` +
        'Responde com dia, horário e o id de cada um. Só leitura, no aparelho.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Parte do título ou do local, ex.: dentista' },
          past: { type: 'boolean', description: `true procura nos últimos ${SEARCH_DAYS} dias; padrão false` },
        },
        required: ['text'],
      },
      async run(params: { text?: unknown; past?: unknown }) {
        const text = fold(asText(params.text, 100));
        if (!text) return { ok: false, reply: CALENDAR_REPLIES.noText };
        const r = ready();
        if ('stop' in r) return r.stop;
        const at = now();
        const [from, to] = params.past === true ? [at - SEARCH_DAYS * DAY_MS, at] : [at, at + SEARCH_DAYS * DAY_MS];
        const events = await r.b.calendarEvents(from, to, SEARCH_READ);
        const found = events.filter((e) => fold(e.title).includes(text) || (e.location !== null && fold(e.location).includes(text)));
        if (found.length === 0) return { ok: true, reply: CALENDAR_REPLIES.noMatch };
        const shown = params.past === true ? found.slice(-MAX_SEARCH_RESULTS).reverse() : found.slice(0, MAX_SEARCH_RESULTS);
        return { ok: true, reply: describeEvents(shown, true) };
      },
    },
    {
      name: 'calendar.calendars',
      label: 'Ver agendas',
      readOnly: true,
      description:
        'Lista as agendas visíveis do aparelho: nome, conta, se aceita eventos novos e qual é a padrão. ' +
        'Quem esconde uma agenda no app de agenda a tira do Edji também.',
      parameters: { type: 'object', properties: {}, required: [] },
      async run() {
        const r = ready();
        if ('stop' in r) return r.stop;
        const list = await r.b.calendarList();
        if (list.length === 0) return { ok: true, reply: CALENDAR_REPLIES.noCalendars };
        const fallback = defaultCalendar(list);
        return {
          ok: true,
          reply: list
            .map((c) => [c.name, c.account, c.writable ? null : 'só leitura', c.id === fallback?.id ? 'padrão para eventos novos' : null].filter(Boolean).join(' · '))
            .join('\n'),
        };
      },
    },
    {
      name: 'calendar.free',
      doing: 'Achando horários livres',
      label: 'Horários livres',
      readOnly: true,
      description:
        'Horários livres da agenda num dia ou em alguns dias seguidos, entre um começo e um fim do dia (padrão 08:00 a 20:00), ' +
        'com duração mínima. Eventos de dia inteiro não ocupam horário. A conta é feita no aparelho.',
      parameters: {
        type: 'object',
        properties: {
          day: { type: 'string', description: 'Primeiro dia, AAAA-MM-DD; padrão hoje' },
          days: { type: 'integer', description: `Quantos dias, de 1 a ${MAX_DAYS}; padrão 1` },
          from: { type: 'string', description: 'Começo do dia, HH:MM; padrão 08:00' },
          to: { type: 'string', description: 'Fim do dia, HH:MM; padrão 20:00' },
          minutes: { type: 'integer', description: 'Duração mínima em minutos; padrão 30' },
        },
        required: [],
      },
      async run(params: { day?: unknown; days?: unknown; from?: unknown; to?: unknown; minutes?: unknown }) {
        const first = params.day === undefined || params.day === null || params.day === '' ? dayKey(now()) : params.day;
        if (!parseDayKey(first)) return { ok: false, reply: CALENDAR_REPLIES.badDay };
        const fromMin = minutesOf(params.from, 8 * 60);
        const toMin = minutesOf(params.to, 20 * 60);
        if (fromMin === null || toMin === null || toMin <= fromMin) return { ok: false, reply: 'Horário inválido. Use HH:MM, com o fim depois do começo.' };
        const r = ready();
        if ('stop' in r) return r.stop;
        const days = intIn(params.days, 1, MAX_DAYS, 1);
        const minMs = intIn(params.minutes, 5, 24 * 60, 30) * 60_000;
        const events = await r.b.calendarEvents(dayRange(first as string)![0], dayRange(addDays(first as string, days - 1))![1], SEARCH_READ);
        const lines: string[] = [];
        for (let i = 0; i < days; i++) {
          const key = addDays(first as string, i);
          const [y, m, d] = parseDayKey(key)!;
          const from = new Date(y, m - 1, d, 0, fromMin).getTime();
          const to = new Date(y, m - 1, d, 0, toMin).getTime();
          const slots = freeSlots(events, Math.max(from, i === 0 ? Math.min(now(), to) : from), to, minMs);
          if (slots.length) lines.push(`${longDay(key)}: ${slots.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(', ')}`);
        }
        return { ok: true, reply: lines.length ? lines.join('\n') : CALENDAR_REPLIES.noFree };
      },
    },
    {
      name: 'calendar.add',
      doing: 'Marcando na agenda',
      label: 'Marcar evento',
      description:
        'Marca um evento na agenda do aparelho, direto, sem confirmar antes: a pessoa pode desfazer depois. ' +
        'Sem agenda, vai para a padrão (calendar__calendars). Só a data no início marca o dia inteiro. Não convida ninguém. ' +
        'Para evento recorrente use repeat (a primeira data é start); sem until nem count, repete para sempre.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Título, ex.: Dentista' },
          start: { type: 'string', description: 'Início, AAAA-MM-DDTHH:MM no horário do aparelho; só AAAA-MM-DD para o dia inteiro' },
          end: { type: 'string', description: 'Fim, AAAA-MM-DDTHH:MM; no dia inteiro, o último dia AAAA-MM-DD. Opcional' },
          minutes: { type: 'integer', description: `Duração em minutos, quando não há fim; padrão ${DEFAULT_MINUTES}` },
          location: { type: 'string', description: 'Local, opcional' },
          calendar: { type: 'string', description: 'Nome da agenda, opcional, ex.: Trabalho' },
          repeat: {
            type: 'object',
            description: 'Repetição, opcional. Ex.: toda segunda e quarta = {freq:"weekly",days:["MO","WE"]}; segunda sexta do mês = {freq:"monthly",nth:2,days:["FR"]}',
            properties: {
              freq: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'] },
              interval: { type: 'integer', description: 'A cada N períodos (2 = quinzenal com weekly); padrão 1' },
              days: { type: 'array', items: { type: 'string', enum: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] }, description: 'Dias da semana (weekly ou monthly com nth). Sem days no weekly, repete no dia de start' },
              nth: { type: 'integer', description: 'Com monthly e um dia em days: 1 a 5, ou -1 para o último' },
              until: { type: 'string', description: 'Último dia, AAAA-MM-DD. Não use com count' },
              count: { type: 'integer', description: 'Número de ocorrências. Não use com until' },
            },
            required: ['freq'],
          },
        },
        required: ['title', 'start'],
      },
      async run(params: { title?: unknown; start?: unknown; end?: unknown; minutes?: unknown; location?: unknown; calendar?: unknown; repeat?: unknown }, ctx: PluginContext) {
        const title = asText(params.title, 200);
        if (!title) return { ok: false, reply: CALENDAR_REPLIES.noTitle };
        const startText = asText(params.start, 40);
        const allDay = parseDayKey(startText) !== null;
        let begin: number;
        let end: number;
        if (allDay) {
          const last = asText(params.end, 40) || startText;
          const bounds = allDayBounds(startText, last);
          if (!bounds) return { ok: false, reply: CALENDAR_REPLIES.badEnd };
          [begin, end] = bounds;
        } else {
          const at = parseOccurredAt(startText);
          if (at === null || !/[T ]\d{2}:\d{2}/.test(startText)) return { ok: false, reply: CALENDAR_REPLIES.badStart };
          begin = at;
          const endText = asText(params.end, 40);
          const until = endText ? parseOccurredAt(endText) : begin + intIn(params.minutes, 5, 24 * 60, DEFAULT_MINUTES) * 60_000;
          if (until === null || until <= begin) return { ok: false, reply: CALENDAR_REPLIES.badEnd };
          end = until;
        }
        let rrule: string | null = null;
        let repeatText = '';
        if (params.repeat !== undefined && params.repeat !== null) {
          if (typeof params.repeat !== 'object' || Array.isArray(params.repeat)) return { ok: false, reply: 'Repetição inválida: repeat é um objeto com freq.' };
          const built = buildRrule(params.repeat as Repeat, allDay);
          if (!built.ok) return { ok: false, reply: built.reply };
          rrule = built.rrule;
          repeatText = `, repete ${built.text}`;
        }
        const r = ready();
        if ('stop' in r) return r.stop;
        const location = asText(params.location, 200) || null;
        try {
          let calendar: DeviceCalendar | null = null;
          const name = fold(asText(params.calendar, 100));
          const list = await r.b.calendarList();
          if (name) {
            calendar = list.find((c) => c.writable && fold(c.name) === name) ?? null;
            if (!calendar) {
              const names = list.filter((c) => c.writable).map((c) => c.name);
              return { ok: false, reply: `Não achei a agenda "${asText(params.calendar, 100)}". Agendas que aceitam eventos: ${names.join(', ') || 'nenhuma'}.` };
            }
          } else {
            calendar = defaultCalendar(list);
          }
          const id = await r.b.calendarInsert(calendar?.id ?? null, title, begin, end, allDay, location, rrule);
          const label = changeLabel(title, { begin, end, allDay });
          const change = await recordChange(ctx.db, { op: 'add', eventId: id, instanceBegin: begin, instanceEnd: end, exceptionId: null, snapshot: null, label }, now());
          return {
            ok: true,
            reply: `Marcado: ${label}${repeatText}${calendar ? `, na agenda ${calendar.name}` : ''}${location ? `, em ${location}` : ''}. (mudança ${change}; dá para desfazer em 24 h)`,
            undo: undoOf(change, label),
          };
        } catch (e) {
          return failure(e);
        }
      },
    },
    {
      name: 'calendar.move',
      doing: 'Mudando o evento',
      label: 'Mudar evento',
      description:
        'Muda o horário de um evento da agenda pelo id (de calendar__events ou calendar__search), direto: a pessoa pode desfazer depois. ' +
        'Sem fim, mantém a duração. Num evento que se repete, scope "this" (padrão) muda só essa data e "all" muda a série. ' +
        'Se a pessoa organiza e há convidados, o app pede a aprovação dela antes.',
      parameters: {
        type: 'object',
        properties: {
          event: { type: 'string', description: 'Id do evento, ex.: 12@1796947200000' },
          start: { type: 'string', description: 'Novo início, AAAA-MM-DDTHH:MM' },
          end: { type: 'string', description: 'Novo fim, AAAA-MM-DDTHH:MM; opcional' },
          scope: { type: 'string', enum: ['this', 'all'], description: 'Num evento que se repete: só essa data (this) ou a série (all)' },
        },
        required: ['event', 'start'],
      },
      needsApproval: asksFirst,
      async run(params: { event?: unknown; start?: unknown; end?: unknown; scope?: unknown }, ctx: PluginContext) {
        const r = ready();
        if ('stop' in r) return r.stop;
        try {
          const found = await instanceOf(r.b, params.event);
          if ('stop' in found) return found.stop;
          const { e } = found;
          if (e.allDay) return { ok: false, reply: 'Por enquanto só mudo eventos com horário; um de dia inteiro, cancele e marque de novo.' };
          const begin = parseOccurredAt(asText(params.start, 40));
          if (begin === null) return { ok: false, reply: CALENDAR_REPLIES.badStart };
          const endText = asText(params.end, 40);
          const end = endText ? parseOccurredAt(endText) : begin + (e.end - e.begin);
          if (end === null || end <= begin) return { ok: false, reply: CALENDAR_REPLIES.badEnd };
          const single = e.recurring && onlyThis(params.scope);
          const snapshot = await r.b.calendarSnapshot(e.id);
          const exceptionId = await r.b.calendarMove(e.id, e.begin, begin, end, single);
          const label = changeLabel(e.title, { begin, end, allDay: false });
          const change = await recordChange(
            ctx.db,
            { op: 'move', eventId: e.id, instanceBegin: e.begin, instanceEnd: e.end, exceptionId, snapshot, label: changeLabel(e.title, e) },
            now(),
          );
          const which = e.recurring ? (single ? ' (só essa data)' : ' (a série toda)') : '';
          return { ok: true, reply: `Mudado${which}: ${label}. (mudança ${change}; dá para desfazer em 24 h)`, undo: undoOf(change, label) };
        } catch (err) {
          return failure(err);
        }
      },
    },
    {
      name: 'calendar.cancel',
      doing: 'Cancelando o evento',
      label: 'Cancelar evento',
      description:
        'Cancela um evento da agenda pelo id, direto: a pessoa pode desfazer depois. Num evento que se repete, scope "this" (padrão) ' +
        'cancela só essa data e "all" apaga a série. Se a pessoa organiza e há convidados, o app pede a aprovação dela antes.',
      parameters: {
        type: 'object',
        properties: {
          event: { type: 'string', description: 'Id do evento, ex.: 12@1796947200000' },
          scope: { type: 'string', enum: ['this', 'all'], description: 'Num evento que se repete: só essa data (this) ou a série (all)' },
        },
        required: ['event'],
      },
      needsApproval: asksFirst,
      async run(params: { event?: unknown; scope?: unknown }, ctx: PluginContext) {
        const r = ready();
        if ('stop' in r) return r.stop;
        try {
          const found = await instanceOf(r.b, params.event);
          if ('stop' in found) return found.stop;
          const { e } = found;
          const single = e.recurring && onlyThis(params.scope);
          const snapshot = await r.b.calendarSnapshot(e.id);
          const exceptionId = await r.b.calendarCancel(e.id, e.begin, single);
          const label = changeLabel(e.title, e);
          const change = await recordChange(ctx.db, { op: 'cancel', eventId: e.id, instanceBegin: e.begin, instanceEnd: e.end, exceptionId, snapshot, label }, now());
          const which = e.recurring ? (single ? ' (só essa data)' : ' (a série toda)') : '';
          return { ok: true, reply: `Cancelado${which}: ${label}. (mudança ${change}; dá para desfazer em 24 h)`, undo: undoOf(change, label) };
        } catch (err) {
          return failure(err);
        }
      },
    },
    {
      name: 'calendar.undo',
      label: 'Desfazer',
      description:
        'Desfaz uma mudança que o Edji fez na agenda nas últimas 24 horas: sem change, a mais recente. ' +
        'Marcado vira apagado, mudado volta ao horário de antes, cancelado volta para a agenda.',
      parameters: {
        type: 'object',
        properties: { change: { type: 'integer', description: 'Número da mudança, que aparece na resposta de marcar, mudar ou cancelar; opcional' } },
        required: [],
      },
      async run(params: { change?: unknown }, ctx: PluginContext) {
        const id = typeof params.change === 'number' && Number.isInteger(params.change) ? params.change : null;
        const change = await findChange(ctx.db, id, now());
        if (!change) return { ok: false, reply: CALENDAR_REPLIES.nothingToUndo };
        // Already taken back (by voice, say): the person got what they asked for.
        if (change.undoneAt !== null) return { ok: true, reply: CALENDAR_REPLIES.alreadyUndone };
        const r = ready();
        if ('stop' in r) return r.stop;
        if (!(await markUndone(ctx.db, change.id, now()))) return { ok: true, reply: CALENDAR_REPLIES.alreadyUndone };
        try {
          await undoChange(r.b, change);
        } catch (e) {
          await clearUndone(ctx.db, change.id);
          return failure(e);
        }
        const verb = change.op === 'add' ? 'Desmarcado' : change.op === 'move' ? 'De volta ao horário de antes' : 'De volta à agenda';
        return { ok: true, reply: `${verb}: ${change.label}.` };
      },
    },
  ];
}

/** Puts a change back: a new event goes away, a move goes back, a cancelled event returns (with a new id). */
async function undoChange(b: CalendarBackend, c: CalendarChange): Promise<void> {
  if (c.op === 'add') return b.calendarDelete(c.eventId);
  if (c.exceptionId !== null && c.instanceBegin !== null && c.instanceEnd !== null) {
    return b.calendarRevertException(c.exceptionId, c.instanceBegin, c.instanceEnd);
  }
  if (!c.snapshot) throw new Error(CALENDAR_REPLIES.failed);
  if (c.op === 'move') return b.calendarRevert(c.eventId, c.snapshot);
  await b.calendarRestore(c.snapshot);
}

/** Where a new event goes when the person names no calendar (same rule as the native side). */
export function defaultCalendar(list: DeviceCalendar[]): DeviceCalendar | null {
  return list.find((c) => c.primary && c.writable) ?? list.find((c) => c.writable) ?? null;
}
