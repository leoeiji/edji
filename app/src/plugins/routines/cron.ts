/**
 * Cron schedules for `time` routines: validation, next runs and a Portuguese
 * description. Standard 5 fields (`min hour day-of-month month day-of-week`),
 * local time, with lists (`8,12,18`), ranges (`1-5`), steps (`8-18/2`, and star-slash-2)
 * and month/weekday names (`jan`, `mon-fri`). Day-of-month and day-of-week
 * follow Vixie cron: when both are restricted, either one matches.
 * `RoutineEngine`'s native twin lives in `CronRules.kt`: keep them in step.
 */

/** A schedule that fires more often than this a day is refused, so a typo can't drain the battery. */
export const MAX_RUNS_PER_DAY = 24;

export type CronSpec = {
  minutes: number[];
  hours: number[];
  /** 1-31. */
  days: number[];
  /** 1-12. */
  months: number[];
  /** 0-6, Sunday = 0. */
  weekdays: number[];
  daysAny: boolean;
  weekdaysAny: boolean;
};

export type CronResult = { ok: true; spec: CronSpec; expression: string } | { ok: false; reason: string };

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const ALIASES: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
};

export const CRON_ERRORS = {
  empty: 'Falta a expressão cron. Use 5 campos: minuto hora dia-do-mês mês dia-da-semana, ex.: 0 8,12,18 * * *.',
  fields: 'A expressão cron precisa de 5 campos: minuto hora dia-do-mês mês dia-da-semana.',
  tooOften: `Esse horário dispara mais de ${MAX_RUNS_PER_DAY} vezes por dia. O máximo é ${MAX_RUNS_PER_DAY}.`,
  never: 'Essa expressão nunca chega a disparar (ex.: 31 de fevereiro).',
} as const;

const NAMES = ['minuto', 'hora', 'dia do mês', 'mês', 'dia da semana'];

/** Parses and validates one expression. The normalized form has single spaces and no aliases. */
export function parseCron(input: unknown): CronResult {
  const raw = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
  if (!raw) return { ok: false, reason: CRON_ERRORS.empty };
  const expression = ALIASES[raw.toLowerCase()] ?? raw;
  const parts = expression.split(' ');
  if (parts.length !== 5) return { ok: false, reason: CRON_ERRORS.fields };
  try {
    const minutes = field(parts[0], 0, 59, 0);
    const hours = field(parts[1], 0, 23, 1);
    const days = field(parts[2], 1, 31, 2);
    const months = field(parts[3], 1, 12, 3, MONTH_NAMES, 1);
    const weekdayList = field(parts[4], 0, 7, 4, WEEKDAY_NAMES, 0);
    const weekdays = [...new Set(weekdayList.map((d) => d % 7))].sort((a, b) => a - b);
    const spec: CronSpec = {
      minutes,
      hours,
      days,
      months,
      weekdays,
      daysAny: isAny(parts[2]),
      weekdaysAny: isAny(parts[4]),
    };
    if (minutes.length * hours.length > MAX_RUNS_PER_DAY) return { ok: false, reason: CRON_ERRORS.tooOften };
    if (nextRuns(spec, new Date(), 1).length === 0) return { ok: false, reason: CRON_ERRORS.never };
    return { ok: true, spec, expression };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : CRON_ERRORS.fields };
  }
}

function isAny(part: string): boolean {
  return part === '*' || part === '?' || part.startsWith('*/');
}

function field(part: string, min: number, max: number, index: number, names: string[] = [], nameBase = 0): number[] {
  const label = NAMES[index];
  const bad = (what: string) => new Error(`Campo ${label} inválido: ${what}`);
  const out = new Set<number>();
  for (const item of part.split(',')) {
    if (!item) throw bad('item vazio');
    const [range, stepText, extra] = item.split('/');
    if (extra !== undefined) throw bad(item);
    let step = 1;
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText) || Number(stepText) < 1) throw bad(item);
      step = Number(stepText);
    }
    let from: number;
    let to: number;
    if (range === '*' || range === '?') {
      from = min;
      to = index === 4 ? 6 : max;
    } else {
      const [a, b, more] = range.split('-');
      if (more !== undefined) throw bad(item);
      from = value(a, names, nameBase, bad);
      to = b === undefined ? (stepText === undefined ? from : max) : value(b, names, nameBase, bad);
      if (b !== undefined && from > to) throw bad(item);
    }
    if (from < min || to > max) throw bad(`${item} fora de ${min}-${max}`);
    for (let n = from; n <= to; n += step) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

function value(text: string | undefined, names: string[], nameBase: number, bad: (w: string) => Error): number {
  if (text === undefined || text === '') throw bad('valor vazio');
  if (/^\d+$/.test(text)) return Number(text);
  const i = names.indexOf(text.toLowerCase().slice(0, 3));
  if (i < 0 || text.length < 3) throw bad(text);
  return i + nameBase;
}

function matchesDay(spec: CronSpec, day: Date): boolean {
  if (!spec.months.includes(day.getMonth() + 1)) return false;
  const byDate = spec.days.includes(day.getDate());
  const byWeekday = spec.weekdays.includes(day.getDay());
  if (!spec.daysAny && !spec.weekdaysAny) return byDate || byWeekday;
  return (spec.daysAny || byDate) && (spec.weekdaysAny || byWeekday);
}

/** The next [count] runs strictly after [from], in local time. Looks about 8 years ahead (29 de fevereiro). */
export function nextRuns(spec: CronSpec, from: Date, count: number): Date[] {
  const out: Date[] = [];
  for (let offset = 0; offset < 366 * 8 && out.length < count; offset++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
    if (!matchesDay(spec, day)) continue;
    for (const h of spec.hours) {
      for (const m of spec.minutes) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
        if (at.getTime() > from.getTime() && out.length < count) out.push(at);
      }
    }
  }
  return out;
}

// Portuguese description

const WEEKDAY_PT = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTH_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function joinPt(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

function clock(h: number, m: number): string {
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

function describeTimes(spec: CronSpec): string {
  const { hours, minutes } = spec;
  if (hours.length === 24) {
    if (minutes.length === 1 && minutes[0] === 0) return 'toda hora cheia';
    if (minutes.length === 1) return `a cada hora, no minuto ${minutes[0]}`;
  }
  const step = hours.length > 2 ? hours[1] - hours[0] : 0;
  const even = step > 1 && hours[0] === 0 && hours.every((h, i) => h === i * step) && 24 - hours[hours.length - 1] === step;
  if (even && minutes.length === 1 && minutes[0] === 0) return `a cada ${step} horas`;
  const times = hours.flatMap((h) => minutes.map((m) => clock(h, m)));
  return `às ${joinPt(times)}`;
}

function describeDay(spec: CronSpec): string {
  const key = spec.weekdays.join(',');
  const byWeekday = spec.weekdaysAny
    ? ''
    : key === '1,2,3,4,5'
      ? 'em dias úteis'
      : key === '0,6'
        ? 'nos fins de semana'
        : `toda ${joinPt(spec.weekdays.map((d) => WEEKDAY_PT[d]))}`;
  const byDate = spec.daysAny
    ? ''
    : spec.days.length === 1
      ? `no dia ${spec.days[0]} do mês`
      : `nos dias ${joinPt(spec.days.map(String))} do mês`;
  const month = spec.months.length === 12 ? '' : `em ${joinPt(spec.months.map((m) => MONTH_PT[m - 1]))}`;
  const day = byWeekday && byDate ? `${byDate} ou ${byWeekday}` : byWeekday || byDate;
  if (day) return month ? `${day}, ${month},` : day;
  return month ? `todo dia, ${month},` : 'todo dia';
}

/** "todo dia às 8h, 12h e 18h", "em dias úteis às 9h30", "a cada 2 horas": lowercase, no final period. */
export function describeCron(spec: CronSpec): string {
  return `${describeDay(spec)} ${describeTimes(spec)}`;
}

/** The first time of day of a schedule, `HH:mm`: kept in `Trigger.at` so older readers still show something. */
export function firstTime(spec: CronSpec): string {
  return `${String(spec.hours[0]).padStart(2, '0')}:${String(spec.minutes[0]).padStart(2, '0')}`;
}

/** [describeCron] for a stored expression; the expression itself if it no longer parses. */
export function describeCronText(expression: string): string {
  const parsed = parseCron(expression);
  return parsed.ok ? describeCron(parsed.spec) : expression;
}
