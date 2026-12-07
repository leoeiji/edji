import { parseDayKey } from '@/core/dates';

/** What the agent says to repeat an event; `buildRrule` turns it into an RFC 5545 RRULE. */
export type Repeat = {
  freq?: unknown;
  interval?: unknown;
  days?: unknown;
  nth?: unknown;
  until?: unknown;
  count?: unknown;
};

const FREQS: Record<string, string> = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** Safety net: an endless series is fine, but a typo like count 5000 is not. */
export const MAX_COUNT = 1000;

export type RruleResult = { ok: true; rrule: string; text: string } | { ok: false; reply: string };

const PT_DAYS: Record<string, string> = { SU: 'domingo', MO: 'segunda', TU: 'terça', WE: 'quarta', TH: 'quinta', FR: 'sexta', SA: 'sábado' };

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * The RRULE for a repeat, or the reason (in Portuguese, for the agent) it is
 * invalid. Pure: the start date only matters for the UNTIL of a timed event,
 * which is the end of that local day in UTC.
 */
export function buildRrule(repeat: Repeat, allDay: boolean): RruleResult {
  const freq = FREQS[String(repeat.freq ?? '').toLowerCase()];
  if (!freq) return { ok: false, reply: 'Repetição inválida: freq deve ser daily, weekly, monthly ou yearly.' };
  const interval = repeat.interval === undefined || repeat.interval === null ? 1 : Number(repeat.interval);
  if (!Number.isInteger(interval) || interval < 1 || interval > 99) return { ok: false, reply: 'Repetição inválida: interval deve ser um inteiro de 1 a 99.' };

  let days: string[] = [];
  if (repeat.days !== undefined && repeat.days !== null) {
    if (!Array.isArray(repeat.days)) return { ok: false, reply: 'Repetição inválida: days é uma lista, ex.: ["MO","WE"].' };
    days = repeat.days.map((d) => String(d).toUpperCase());
    if (days.some((d) => !WEEKDAYS.includes(d))) return { ok: false, reply: 'Repetição inválida: days usa SU, MO, TU, WE, TH, FR, SA.' };
    days = [...new Set(days)];
    if (freq !== 'WEEKLY' && freq !== 'MONTHLY') return { ok: false, reply: 'Repetição inválida: days só vale com weekly ou monthly.' };
  }
  let nth: number | null = null;
  if (repeat.nth !== undefined && repeat.nth !== null) {
    nth = Number(repeat.nth);
    if (freq !== 'MONTHLY' || days.length !== 1) return { ok: false, reply: 'Repetição inválida: nth só vale com monthly e um único dia em days (ex.: segunda sexta do mês).' };
    if (!Number.isInteger(nth) || nth === 0 || nth < -1 || nth > 5) return { ok: false, reply: 'Repetição inválida: nth vai de 1 a 5, ou -1 para o último.' };
  }
  if (freq === 'MONTHLY' && days.length > 0 && nth === null) return { ok: false, reply: 'Repetição inválida: monthly com days precisa de nth (ex.: nth 2 e days ["FR"]).' };

  const hasUntil = repeat.until !== undefined && repeat.until !== null && repeat.until !== '';
  const hasCount = repeat.count !== undefined && repeat.count !== null;
  if (hasUntil && hasCount) return { ok: false, reply: 'Repetição inválida: use until ou count, não os dois.' };

  const parts = [`FREQ=${freq}`];
  if (interval > 1) parts.push(`INTERVAL=${interval}`);
  if (days.length) parts.push(`BYDAY=${days.map((d) => (nth !== null ? `${nth}${d}` : d)).join(',')}`);

  let ending = 'sem data para acabar';
  if (hasCount) {
    const count = Number(repeat.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return { ok: false, reply: `Repetição inválida: count vai de 1 a ${MAX_COUNT}.` };
    parts.push(`COUNT=${count}`);
    ending = `${count} vez${count === 1 ? '' : 'es'}`;
  } else if (hasUntil) {
    const key = String(repeat.until);
    const day = parseDayKey(key);
    if (day === null) return { ok: false, reply: 'Repetição inválida: until deve ser AAAA-MM-DD.' };
    const [y, m, d] = key.split('-').map(Number);
    if (allDay) {
      parts.push(`UNTIL=${y}${pad(m)}${pad(d)}`);
    } else {
      const end = new Date(y, m - 1, d, 23, 59, 59);
      parts.push(`UNTIL=${end.getUTCFullYear()}${pad(end.getUTCMonth() + 1)}${pad(end.getUTCDate())}T${pad(end.getUTCHours())}${pad(end.getUTCMinutes())}${pad(end.getUTCSeconds())}Z`);
    }
    ending = `até ${pad(d)}/${pad(m)}/${y}`;
  }

  const unit: [string, string] = ({ DAILY: ['dia', 'dias'], WEEKLY: ['semana', 'semanas'], MONTHLY: ['mês', 'meses'], YEARLY: ['ano', 'anos'] } as Record<string, [string, string]>)[freq] as [string, string];
  let every = interval === 1 ? `todo ${unit[0]}`.replace('todo semana', 'toda semana') : `a cada ${interval} ${unit[1]}`;
  if (freq === 'DAILY' && interval === 1) every = 'todo dia';
  if (days.length) {
    const names = days.map((d) => PT_DAYS[d]).join(', ');
    every += nth !== null ? ` (${nth === -1 ? 'última' : `${nth}ª`} ${names} do mês)` : ` (${names})`;
  }
  return { ok: true, rrule: parts.join(';'), text: `${every}, ${ending}` };
}
