/**
 * Local dates and times without `Intl`: Hermes may ship without the locale
 * data, and `Date.parse` reads a bare date as UTC midnight, which west of
 * Greenwich is the day before. Every module that reads or writes a day
 * (finance, time, nutrition, the agent's "agora" line) goes through here.
 */

export const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const DAY_MS = 86_400_000;

const two = (n: number) => String(n).padStart(2, '0');

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;

/**
 * ISO 8601 → ms, or null. A bare date is noon of that local day, a time
 * without an offset is local, and `Z` or `±HH:MM` is the exact instant. Days
 * that don't exist are refused.
 */
export function parseOccurredAt(input: string): number | null {
  const m = input.trim().match(ISO_DATE_TIME);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hour = m[4] === undefined ? 12 : Number(m[4]);
  const minute = Number(m[5] ?? 0);
  const second = Number(m[6] ?? 0);
  const ms = Number((m[7] ?? '').padEnd(3, '0').slice(0, 3));
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const zone = m[8]?.toUpperCase();
  if (!zone) return new Date(year, month - 1, day, hour, minute, second, ms).getTime();
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  if (zone === 'Z') return utc;
  const [zoneHours, zoneMinutes] = [Number(zone.slice(1, 3)), Number(zone.slice(3).replace(':', ''))];
  if (zoneHours > 23 || zoneMinutes > 59) return null;
  return utc - (zone.startsWith('-') ? -1 : 1) * (zoneHours * 60 + zoneMinutes) * 60_000;
}

/** `-03:00`: the phone's offset from UTC at [at]. */
export function utcOffset(at: number): string {
  const offset = -new Date(at).getTimezoneOffset();
  return `${offset < 0 ? '-' : '+'}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
}

/** `2026-11-01T12:00:00-03:00`: [at] on the local clock, so the day read is the day it counts in. */
export function formatLocalDateTime(at: number): string {
  const d = new Date(at);
  return `${dayKey(at)}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${utcOffset(at)}`;
}

/** `2026-12-01`: the local day of [at]. */
export function dayKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** `YYYY-MM-DD` → [year, month 1-12, day], or null for a malformed or impossible day. */
export function parseDayKey(input: unknown): [number, number, number] | null {
  const m = typeof input === 'string' ? input.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(y, mo - 1, d);
  return check.getFullYear() === y && check.getMonth() === mo - 1 && check.getDate() === d ? [y, mo, d] : null;
}

/** Start (inclusive) and end (exclusive) of a local day, in ms. Days of 23 or 25 hours stay right. */
export function dayRange(key: string): [number, number] | null {
  const p = parseDayKey(key);
  if (!p) return null;
  const [y, m, d] = p;
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}

/** [key] moved by [days] calendar days (negative goes back). */
export function addDays(key: string, days: number): string {
  const p = parseDayKey(key);
  if (!p) throw new Error(`Bad day ${key}`);
  return dayKey(new Date(p[0], p[1] - 1, p[2] + days, 12).getTime());
}

/** Weekday of [key], 0 = Sunday. */
export function weekdayOf(key: string): number {
  const p = parseDayKey(key);
  if (!p) throw new Error(`Bad day ${key}`);
  return new Date(p[0], p[1] - 1, p[2], 12).getDay();
}

/** Calendar days from [from] to [to]; negative when [to] comes first. */
export function daysBetween(from: string, to: string): number {
  const a = parseDayKey(from);
  const b = parseDayKey(to);
  if (!a || !b) throw new Error(`Bad day ${from} or ${to}`);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / DAY_MS);
}

/** "segunda-feira, 01/12/2026". */
export function longDay(key: string): string {
  const p = parseDayKey(key);
  if (!p) throw new Error(`Bad day ${key}`);
  return `${WEEKDAYS[weekdayOf(key)]}, ${two(p[2])}/${two(p[1])}/${p[0]}`;
}

/** "Terça, 1 de dez": a day on a screen. */
export function shortDay(key: string): string {
  const p = parseDayKey(key);
  if (!p) throw new Error(`Bad day ${key}`);
  const weekday = WEEKDAYS[weekdayOf(key)].split('-')[0];
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${p[2]} de ${MONTHS[p[1] - 1].slice(0, 3)}`;
}

/** `14:32` on the local clock. */
export function clock(at: number): string {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * The line the core adds to every model call (chat, voice, routine, light
 * model), recomputed each turn so a conversation that crosses midnight
 * follows the clock: "Agora: segunda-feira, 01/12/2026, 14:32 (UTC-03:00)."
 */
export function nowLine(at: number): string {
  return `Agora: ${longDay(dayKey(at))}, ${clock(at)} (UTC${utcOffset(at)}, ${dayKey(at)}). Use isso para "hoje", "ontem" e horários; para contas de datas, use as ferramentas de tempo quando houver.`;
}
