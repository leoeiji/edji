import { addDays, clock, dayKey, daysBetween, longDay, parseDayKey, parseOccurredAt } from '@/core/dates';
import type { Tool, ToolResult } from '@/core/plugin';
import { addMonths, businessDays, dayOfYear, isoWeek, lastDayOfMonth, nationalHolidays, WEEKDAY_NAMES, weekdayFrom, type Which } from './calendar';

/** Longest span the tools count day by day (ten years). */
const MAX_SPAN_DAYS = 3660;

const BAD_DAY = 'Data inválida. Use AAAA-MM-DD, ex.: 2026-12-04.';
const BAD_TIME = 'Horário inválido. Use HH:MM ou ISO 8601, ex.: 2026-12-01T14:30.';

const fail = (reply: string): ToolResult => ({ ok: false, reply });
const day = (key: string) => `${key} (${longDay(key)})`;
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** An optional day parameter: today when absent, null when malformed. */
function dayParam(v: unknown, now: number): string | null {
  if (v === undefined || v === null || v === '') return dayKey(now);
  return parseDayKey(v) ? (v as string).trim() : null;
}

/** "HH:MM" today or an ISO date-time → ms, or null. */
function timeParam(v: unknown, now: number): number | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const hm = v.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (hm) {
    const [h, m] = [Number(hm[1]), Number(hm[2])];
    if (h > 23 || m > 59) return null;
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
  }
  return /T|\s\d/.test(v) ? parseOccurredAt(v) : null;
}

/** "3 dias", "1 semana e 2 dias". */
function span(days: number): string {
  const n = Math.abs(days);
  const w = Math.floor(n / 7);
  const d = n % 7;
  const dd = `${d} ${d === 1 ? 'dia' : 'dias'}`;
  if (n < 7) return dd;
  const ww = `${w} ${w === 1 ? 'semana' : 'semanas'}`;
  return d ? `${ww} e ${dd}` : ww;
}

/**
 * Date arithmetic for the agent (the "agora" line gives today; these do the
 * counting). Parameters are structured: the model maps "sexta que vem" to
 * `{weekday: 'sexta', which: 'next_week'}` and the app does the math, so a
 * date is never guessed. Local only, no network.
 */
export function timeTools(now: () => number = Date.now): Tool<any>[] {
  return [
    {
      name: 'time.resolve',
      readOnly: true,
      label: 'Calcular data',
      description:
        'Acha uma data a partir de hoje (ou de base): um dia da semana ("sexta que vem"), um dia do mês ("dia 5") ou um deslocamento ' +
        '("daqui a 3 semanas", "mês que vem"). Use em vez de calcular de cabeça. "Sexta que vem" é ambíguo: na dúvida, diga a data escolhida.',
      parameters: {
        type: 'object',
        properties: {
          base: { type: 'string', description: 'Opcional: AAAA-MM-DD de partida; padrão hoje' },
          weekday: { type: 'string', enum: WEEKDAY_NAMES, description: 'Dia da semana procurado' },
          which: {
            type: 'string',
            enum: ['next', 'last', 'this_week', 'next_week'],
            description: 'next: o primeiro depois de base; last: o último antes; this_week/next_week: o da semana de base ou da seguinte (semana de segunda a domingo)',
          },
          day: { type: 'integer', description: 'Dia do mês (1-31); com month e year opcionais, do mês e ano de base' },
          month: { type: 'integer', description: 'Mês (1-12), com day' },
          year: { type: 'integer', description: 'Ano, com day e month' },
          offsetDays: { type: 'integer', description: 'Dias a somar (negativo volta)' },
          offsetWeeks: { type: 'integer', description: 'Semanas a somar' },
          offsetMonths: { type: 'integer', description: 'Meses a somar; dia 31 vira o último dia de mês mais curto' },
        },
      },
      run: async (p: Record<string, unknown>): Promise<ToolResult> => {
        let key = dayParam(p.base, now());
        if (!key) return fail(BAD_DAY);
        if (p.weekday !== undefined) {
          const w = WEEKDAY_NAMES.indexOf(String(p.weekday));
          if (w < 0) return fail(`Dia da semana inválido. Use: ${WEEKDAY_NAMES.join(', ')}.`);
          key = weekdayFrom(key, w, (['next', 'last', 'this_week', 'next_week'].includes(String(p.which)) ? p.which : 'next') as Which);
        } else if (p.day !== undefined) {
          const [by, bm] = parseDayKey(key)!;
          const [d, m, y] = [int(p.day), p.month === undefined ? bm : int(p.month), p.year === undefined ? by : int(p.year)];
          const candidate = d && m && y ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
          if (!parseDayKey(candidate)) return fail('Esse dia não existe nesse mês.');
          key = candidate;
        }
        const months = int(p.offsetMonths) ?? 0;
        if (months) key = addMonths(key, months);
        const days = (int(p.offsetDays) ?? 0) + 7 * (int(p.offsetWeeks) ?? 0);
        if (Math.abs(days) > MAX_SPAN_DAYS || Math.abs(months) > 120) return fail('Deslocamento grande demais (até 10 anos).');
        if (days) key = addDays(key, days);
        const from = daysBetween(dayKey(now()), key);
        const rel = from === 0 ? 'hoje' : from > 0 ? `daqui a ${span(from)}` : `há ${span(from)}`;
        return { ok: true, reply: `${day(key)}, ${rel}.` };
      },
    },
    {
      name: 'time.between',
      doing: 'Contando os dias',
      readOnly: true,
      label: 'Contar tempo',
      description:
        'Quanto tempo entre duas datas (dias, semanas, dias úteis sem feriados nacionais) ou dois horários (horas e minutos). ' +
        'Para "quanto falta para", use from vazio (agora ou hoje).',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Opcional: AAAA-MM-DD, HH:MM ou ISO 8601; padrão agora' },
          to: { type: 'string', description: 'AAAA-MM-DD, HH:MM (hoje) ou ISO 8601' },
        },
        required: ['to'],
      },
      run: async (p: Record<string, unknown>): Promise<ToolResult> => {
        const n = now();
        const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
        if (isDay(p.to) && (p.from === undefined || p.from === '' || isDay(p.from))) {
          const from = dayParam(p.from, n);
          const to = dayParam(p.to, n);
          if (!from || !to) return fail(BAD_DAY);
          const d = daysBetween(from, to);
          if (Math.abs(d) > MAX_SPAN_DAYS) return fail('Intervalo grande demais (até 10 anos).');
          const work = businessDays(from, to);
          return { ok: true, reply: `${span(d)} (${d} ${Math.abs(d) === 1 ? 'dia' : 'dias'}${d < 0 ? ', no passado' : ''}); ${work} ${work === 1 ? 'dia útil' : 'dias úteis'} contando as duas pontas.` };
        }
        const from = p.from === undefined || p.from === '' ? n : timeParam(p.from, n);
        const to = timeParam(p.to, n);
        if (from === null || to === null) return fail(BAD_TIME);
        const minutes = Math.round((to - from) / 60_000);
        const h = Math.floor(Math.abs(minutes) / 60);
        const m = Math.abs(minutes) % 60;
        const text = h ? `${h} h${m ? ` e ${m} min` : ''}` : `${m} min`;
        return { ok: true, reply: minutes < 0 ? `Já passou: foi há ${text}.` : `Faltam ${text}.` };
      },
    },
    {
      name: 'time.add',
      readOnly: true,
      label: 'Somar horas',
      description: 'Soma ou subtrai minutos e horas de um horário ("daqui a 40 minutos", "2h30 depois das 14h").',
      parameters: {
        type: 'object',
        properties: {
          at: { type: 'string', description: 'Opcional: HH:MM (hoje) ou ISO 8601; padrão agora' },
          minutes: { type: 'integer', description: 'Minutos a somar (negativo volta)' },
          hours: { type: 'integer', description: 'Horas a somar' },
        },
      },
      run: async (p: Record<string, unknown>): Promise<ToolResult> => {
        const n = now();
        const at = p.at === undefined || p.at === '' ? n : timeParam(p.at, n);
        if (at === null) return fail(BAD_TIME);
        const delta = (int(p.minutes) ?? 0) + 60 * (int(p.hours) ?? 0);
        if (Math.abs(delta) > 60 * 24 * 366) return fail('Até um ano.');
        const result = at + delta * 60_000;
        const sameDay = dayKey(result) === dayKey(n);
        return { ok: true, reply: sameDay ? `${clock(result)} de hoje.` : `${clock(result)} de ${longDay(dayKey(result))}.` };
      },
    },
    {
      name: 'time.calendar',
      doing: 'Fazendo as contas da data',
      readOnly: true,
      label: 'Ver calendário',
      description: 'Sobre um dia: dia da semana, semana do ano, dia do ano, último dia do mês e se é feriado nacional.',
      parameters: {
        type: 'object',
        properties: { date: { type: 'string', description: 'Opcional: AAAA-MM-DD; padrão hoje' } },
      },
      run: async (p: Record<string, unknown>): Promise<ToolResult> => {
        const key = dayParam(p.date, now());
        if (!key) return fail(BAD_DAY);
        const holiday = nationalHolidays(parseDayKey(key)![0]).find((h) => h.day === key);
        const parts = [day(key), `semana ${isoWeek(key)} do ano`, `dia ${dayOfYear(key)} do ano`, `o mês termina em ${lastDayOfMonth(key)}`];
        if (holiday) parts.push(holiday.optional ? `ponto facultativo: ${holiday.name}` : `feriado nacional: ${holiday.name}`);
        return { ok: true, reply: `${parts.join('; ')}.` };
      },
    },
    {
      name: 'time.holidays',
      readOnly: true,
      label: 'Ver feriados',
      description: 'Feriados nacionais e pontos facultativos federais de um ano. Estaduais e municipais ficam de fora.',
      parameters: {
        type: 'object',
        properties: { year: { type: 'integer', description: 'Opcional: ano; padrão o atual' } },
      },
      run: async (p: Record<string, unknown>): Promise<ToolResult> => {
        const year = p.year === undefined ? new Date(now()).getFullYear() : int(p.year);
        if (!year || year < 1900 || year > 2200) return fail('Ano inválido.');
        const list = nationalHolidays(year).map((h) => `${h.day} ${h.name}${h.optional ? ' (ponto facultativo)' : ''}`);
        return { ok: true, reply: list.join('\n') };
      },
    },
  ];
}
