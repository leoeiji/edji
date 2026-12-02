import { addDays, dayKey, daysBetween, parseDayKey, weekdayOf } from '@/core/dates';

/** Weekday names the tools accept, Sunday first (`Date.getDay` order). */
export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * Which occurrence of a weekday, from [base]:
 * `next` the first one after base (never base itself), `last` the last one
 * before it, `this_week` and `next_week` the one in base's calendar week or
 * the following one (weeks start on Monday).
 */
export type Which = 'next' | 'last' | 'this_week' | 'next_week';

/** 1 for Monday … 7 for Sunday: the Brazilian week. */
const isoWeekday = (key: string) => ((weekdayOf(key) + 6) % 7) + 1;

export function weekdayFrom(base: string, weekday: number, which: Which): string {
  if (which === 'next') {
    const ahead = (weekday - weekdayOf(base) + 7) % 7 || 7;
    return addDays(base, ahead);
  }
  if (which === 'last') {
    const back = (weekdayOf(base) - weekday + 7) % 7 || 7;
    return addDays(base, -back);
  }
  const monday = addDays(base, 1 - isoWeekday(base));
  const target = ((weekday + 6) % 7) + 1;
  return addDays(monday, target - 1 + (which === 'next_week' ? 7 : 0));
}

/** [key] moved by [months], clamped to the last day of a shorter month (31/01 + 1 → 28/02). */
export function addMonths(key: string, months: number): string {
  const [y, m, d] = parseDayKey(key)!;
  const first = new Date(y, m - 1 + months, 1, 12);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12).getDate();
  return dayKey(new Date(first.getFullYear(), first.getMonth(), Math.min(d, last), 12).getTime());
}

export function lastDayOfMonth(key: string): string {
  const [y, m] = parseDayKey(key)!;
  return dayKey(new Date(y, m, 0, 12).getTime());
}

/** ISO 8601 week number: the week with the year's first Thursday is week 1. */
export function isoWeek(key: string): number {
  const thursday = addDays(key, 4 - isoWeekday(key));
  const [year] = parseDayKey(thursday)!;
  return Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1;
}

export function dayOfYear(key: string): number {
  return daysBetween(`${parseDayKey(key)![0]}-01-01`, key) + 1;
}

/** Easter Sunday (anonymous Gregorian algorithm), the base of the movable dates. */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export type Holiday = { day: string; name: string; optional: boolean };

/**
 * National holidays of Brazil in [year], by date. `optional` marks the
 * federal "pontos facultativos" (Carnaval, Quarta-feira de Cinzas, Corpus
 * Christi). State and city holidays are left out: they depend on where the
 * person is.
 */
export function nationalHolidays(year: number): Holiday[] {
  const e = easter(year);
  const fixed: [string, string][] = [
    ['01-01', 'Confraternização Universal'],
    ['04-21', 'Tiradentes'],
    ['05-01', 'Dia do Trabalho'],
    ['09-07', 'Independência do Brasil'],
    ['10-12', 'Nossa Senhora Aparecida'],
    ['11-02', 'Finados'],
    ['11-15', 'Proclamação da República'],
    ['12-25', 'Natal'],
  ];
  if (year >= 2024) fixed.push(['11-20', 'Dia Nacional de Zumbi e da Consciência Negra']);
  const list: Holiday[] = [
    ...fixed.map(([md, name]) => ({ day: `${year}-${md}`, name, optional: false })),
    { day: addDays(e, -2), name: 'Sexta-feira Santa', optional: false },
    { day: addDays(e, -48), name: 'Carnaval (segunda)', optional: true },
    { day: addDays(e, -47), name: 'Carnaval (terça)', optional: true },
    { day: addDays(e, -46), name: 'Quarta-feira de Cinzas (até 14h)', optional: true },
    { day: addDays(e, 60), name: 'Corpus Christi', optional: true },
  ];
  return list.sort((a, b) => a.day.localeCompare(b.day));
}

/** Weekdays (Monday to Friday) from [from] to [to], both included, minus national holidays that are not optional. */
export function businessDays(from: string, to: string): number {
  const [start, end] = daysBetween(from, to) >= 0 ? [from, to] : [to, from];
  const years = new Set<number>();
  for (let y = parseDayKey(start)![0]; y <= parseDayKey(end)![0]; y++) years.add(y);
  const off = new Set([...years].flatMap((y) => nationalHolidays(y).filter((h) => !h.optional).map((h) => h.day)));
  let count = 0;
  for (let k = start; daysBetween(k, end) >= 0; k = addDays(k, 1)) {
    const w = weekdayOf(k);
    if (w !== 0 && w !== 6 && !off.has(k)) count++;
  }
  return count;
}
