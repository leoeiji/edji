import { formatBRLRounded } from './money';
import { NO_CATEGORY, type Transaction } from './transaction';

/**
 * The month on its own (issue #21): where the money went, on which days and
 * at what time, computed on the device with no model (the same entries always
 * give the same numbers and sentences). Nothing is compared with other months:
 * last months are read only to find recurring charges. Only spending (`out`)
 * counts. Recurring charges (rent, subscriptions) are kept apart as "fixos" so
 * they don't flatten the day-to-day charts.
 */

/**
 * A recurring charge: a description seen exactly once in each of the last
 * three months, every amount within 10% of this month's. Two months were not
 * enough: a pharmacy visited once a month passed.
 */
const RECURRING_TOLERANCE = 0.1;
/** How many purchases "Maiores compras" lists. */
const BIGGEST = 3;
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export type DayBar = {
  day: number;
  weekday: number;
  future: boolean;
  /** Day-to-day spending of the day, recurring charges left out. */
  cents: number;
  /** 0-1 against the month's heaviest day. */
  height: number;
  /** Nothing at all went out that day, fixed or not. */
  empty: boolean;
  /** A recurring charge fell on this day. */
  hasFixed: boolean;
};

export type CategorySlice = {
  /** `''` for entries without a category, otherwise the category id. */
  key: string;
  name: string;
  uncategorized: boolean;
  cents: number;
  /** Share of the day-to-day spending, 0-1. */
  share: number;
  count: number;
  /** Per day of the month (index 0 is day 1): 0 nothing, 1 some, 2 one of the category's heaviest days. */
  days: (0 | 1 | 2)[];
};

export type FixedCharge = { description: string; cents: number; day: number };

export type Daypart = { key: 'dawn' | 'morning' | 'afternoon' | 'night'; label: string; hours: string; cents: number };

export type MonthDashboard = {
  isCurrent: boolean;
  /** Days of the month already lived (all of them for a past month). */
  daysPassed: number;
  totalDays: number;
  firstWeekday: number;
  /** Everything that went out. */
  spentCents: number;
  /** [spentCents] without the recurring charges. */
  dailyCents: number;
  fixedCents: number;
  /** [dailyCents] per day lived. */
  perDayCents: number;
  /** Where the current month ends at this pace, fixed charges included; null for a past month or before the 3rd. */
  projectionCents: number | null;
  /** Days lived with nothing going out. */
  freeDays: number;
  days: DayBar[];
  /** Day-to-day spending per category, biggest first, "Sem categoria" last. */
  categories: CategorySlice[];
  categoriesHeadline: string | null;
  fixed: FixedCharge[];
  /** Day-to-day spending per weekday, Sunday first. */
  weekdays: number[];
  weekdaysHeadline: string | null;
  dayparts: Daypart[];
  /** Entries with no time (a bare date is stored at noon), left out of [dayparts]. */
  untimed: number;
  /** The biggest day-to-day purchases. */
  biggest: Transaction[];
};

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

const key = (description: string) => description.toLocaleLowerCase('pt-BR');
const sum = (txs: Transaction[]) => txs.reduce((s, t) => s + t.amountCents, 0);
const dayOf = (t: Transaction) => new Date(t.occurredAt).getDate();
const categoryKey = (t: Transaction) => (t.categoryId === null ? '' : String(t.categoryId));
const pct = (share: number) => `${Math.round(share * 100)}%`;

/** A bare date is stored at local noon to the millisecond (`parseOccurredAt`): no real time to place. */
export function hasTime(t: Transaction): boolean {
  const d = new Date(t.occurredAt);
  return !(d.getHours() === 12 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0);
}

/** Which part of the day an hour (0-23) is in. */
export function daypartOf(hour: number): Daypart['key'] {
  return hour < 6 ? 'dawn' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'night';
}

/**
 * The dashboard of [year]/[month] (1-12) from its entries ([current]), as of
 * [now]. [previous] and [older] are the two months before, only to find
 * recurring charges. A past month is read whole; the current one up to today.
 */
export function buildMonthDashboard(
  current: Transaction[],
  year: number,
  month: number,
  now: number,
  previous: Transaction[] = [],
  older: Transaction[] = [],
): MonthDashboard {
  const today = new Date(now);
  const isCurrent = today.getFullYear() === year && today.getMonth() + 1 === month;
  const totalDays = daysInMonth(year, month);
  const daysPassed = isCurrent ? today.getDate() : totalDays;

  const out = current.filter((t) => t.direction === 'out' && dayOf(t) <= daysPassed);
  const fixedIds = recurringIds(
    out,
    previous.filter((t) => t.direction === 'out'),
    older.filter((t) => t.direction === 'out'),
  );
  const daily = out.filter((t) => !fixedIds.has(t.id));
  const fixedTx = out.filter((t) => fixedIds.has(t.id));
  const spentCents = sum(out);
  const dailyCents = sum(daily);
  const fixedCents = spentCents - dailyCents;
  const perDayCents = Math.round(dailyCents / daysPassed);
  const projectionCents = isCurrent && daysPassed >= 3 ? Math.round((dailyCents / daysPassed) * totalDays) + fixedCents : null;

  const days = dayBars(out, fixedIds, year, month, daysPassed, totalDays);
  const categories = slices(daily, totalDays);
  const named = categories.filter((c) => !c.uncategorized);
  const categoriesHeadline = named.length ? `${named[0].name} levou ${pct(named[0].share)} do dia a dia.` : null;

  const weekdays = Array<number>(7).fill(0);
  for (const t of daily) weekdays[new Date(t.occurredAt).getDay()] += t.amountCents;
  const top = weekdays.indexOf(Math.max(...weekdays));
  const weekdaysHeadline = dailyCents > 0 ? `${capitalize(WEEKDAYS[top])} leva ${pct(weekdays[top] / dailyCents)} do dia a dia.` : null;

  const dayparts: Daypart[] = [
    { key: 'dawn', label: 'Madrugada', hours: '0–6h', cents: 0 },
    { key: 'morning', label: 'Manhã', hours: '6–12h', cents: 0 },
    { key: 'afternoon', label: 'Tarde', hours: '12–18h', cents: 0 },
    { key: 'night', label: 'Noite', hours: '18–24h', cents: 0 },
  ];
  let untimed = 0;
  for (const t of daily) {
    if (!hasTime(t)) untimed++;
    else dayparts.find((p) => p.key === daypartOf(new Date(t.occurredAt).getHours()))!.cents += t.amountCents;
  }

  const fixed = fixedTx
    .map((t) => ({ description: t.description, cents: t.amountCents, day: dayOf(t) }))
    .sort((a, b) => b.cents - a.cents);

  const biggest = [...daily].sort((a, b) => b.amountCents - a.amountCents || b.occurredAt - a.occurredAt).slice(0, BIGGEST);

  return {
    isCurrent,
    daysPassed,
    totalDays,
    firstWeekday: new Date(year, month - 1, 1).getDay(),
    spentCents,
    dailyCents,
    fixedCents,
    perDayCents,
    projectionCents,
    freeDays: days.filter((d) => !d.future && d.empty).length,
    days,
    categories,
    categoriesHeadline,
    fixed,
    weekdays,
    weekdaysHeadline,
    dayparts,
    untimed,
    biggest,
  };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function dayBars(out: Transaction[], fixedIds: Set<number>, year: number, month: number, daysPassed: number, totalDays: number): DayBar[] {
  const cents = Array<number>(totalDays + 1).fill(0);
  const any = Array<boolean>(totalDays + 1).fill(false);
  const fixed = Array<boolean>(totalDays + 1).fill(false);
  for (const t of out) {
    const d = dayOf(t);
    any[d] = true;
    if (fixedIds.has(t.id)) fixed[d] = true;
    else cents[d] += t.amountCents;
  }
  const max = Math.max(1, ...cents);
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const days: DayBar[] = [];
  for (let d = 1; d <= totalDays; d++) {
    const future = d > daysPassed;
    days.push({
      day: d,
      weekday: (firstWeekday + d - 1) % 7,
      future,
      cents: future ? 0 : cents[d],
      height: future ? 0 : cents[d] / max,
      empty: !future && !any[d],
      hasFixed: fixed[d],
    });
  }
  return days;
}

function slices(daily: Transaction[], totalDays: number): CategorySlice[] {
  const total = sum(daily);
  const groups = new Map<string, Transaction[]>();
  for (const t of daily) groups.set(categoryKey(t), [...(groups.get(categoryKey(t)) ?? []), t]);
  const result: CategorySlice[] = [...groups.entries()].map(([k, txs]) => {
    const perDay = Array<number>(totalDays).fill(0);
    for (const t of txs) perDay[dayOf(t) - 1] += t.amountCents;
    // A category's heaviest days: the top quarter of its spending days, at least one.
    const sorted = perDay.filter((c) => c > 0).sort((a, b) => b - a);
    const heavy = sorted[Math.max(0, Math.ceil(sorted.length / 4) - 1)] ?? 0;
    const cents = sum(txs);
    return {
      key: k,
      name: txs[0].category ?? NO_CATEGORY,
      uncategorized: k === '',
      cents,
      share: total ? cents / total : 0,
      count: txs.length,
      days: perDay.map((c): 0 | 1 | 2 => (c === 0 ? 0 : sorted.length > 1 && c >= heavy ? 2 : 1)),
    };
  });
  return result.sort((a, b) => Number(a.uncategorized) - Number(b.uncategorized) || b.cents - a.cents);
}

/** Ids of the entries of [out] that are recurring charges (see RECURRING_TOLERANCE). */
export function recurringIds(out: Transaction[], prevOut: Transaction[], olderOut: Transaction[]): Set<number> {
  const group = (txs: Transaction[]) => {
    const m = new Map<string, Transaction[]>();
    for (const t of txs) m.set(key(t.description), [...(m.get(key(t.description)) ?? []), t]);
    return m;
  };
  const months = [group(prevOut), group(olderOut)];
  const ids = new Set<number>();
  for (const [k, txs] of group(out)) {
    if (txs.length !== 1) continue;
    const t = txs[0];
    const near = (m: Map<string, Transaction[]>) => {
      const other = m.get(k);
      return other?.length === 1 && Math.abs(other[0].amountCents - t.amountCents) <= t.amountCents * RECURRING_TOLERANCE;
    };
    if (months.every(near)) ids.add(t.id);
  }
  return ids;
}

export type DayDetail = {
  day: number;
  weekday: number;
  /** Spending of the day, fixed charges included, and its entries (income too), by time. */
  outCents: number;
  entries: Transaction[];
  /** Spending of the day per category, biggest first. */
  categories: { key: string; name: string; uncategorized: boolean; cents: number }[];
  /** "O dia mais pesado do mês até agora." or null. */
  note: string | null;
};

/** One day of the dashboard's month, for the sheet that opens on a bar. */
export function dayDetail(dashboard: MonthDashboard, current: Transaction[], day: number): DayDetail {
  const entries = current.filter((t) => dayOf(t) === day).sort((a, b) => a.occurredAt - b.occurredAt || a.id - b.id);
  const out = entries.filter((t) => t.direction === 'out');
  const by = new Map<string, { key: string; name: string; uncategorized: boolean; cents: number }>();
  for (const t of out) {
    const k = categoryKey(t);
    const c = by.get(k) ?? { key: k, name: t.category ?? NO_CATEGORY, uncategorized: k === '', cents: 0 };
    c.cents += t.amountCents;
    by.set(k, c);
  }
  const bar = dashboard.days[day - 1];
  const heaviest = Math.max(...dashboard.days.map((d) => d.cents));
  const note =
    bar && bar.cents > 0 && bar.cents === heaviest && dashboard.days.filter((d) => d.cents === heaviest).length === 1
      ? `O dia mais pesado do mês${dashboard.isCurrent ? ' até agora' : ''}. A média é ${formatBRLRounded(dashboard.perDayCents)} por dia.`
      : bar && !bar.future && bar.empty
        ? 'Nada saiu neste dia.'
        : null;
  return {
    day,
    weekday: bar?.weekday ?? 0,
    outCents: sum(out),
    entries,
    categories: [...by.values()].sort((a, b) => b.cents - a.cents),
    note,
  };
}

export type Merchant = { description: string; count: number; cents: number; lastAt: number };

export type CategoryDetail = {
  key: string;
  name: string;
  uncategorized: boolean;
  cents: number;
  count: number;
  avgCents: number;
  share: number;
  /** Per day of the month (index 0 is day 1), in cents; and whether the day is still to come. */
  days: { cents: number; future: boolean; level: 0 | 1 | 2 | 3 | 4 }[];
  firstWeekday: number;
  /** "Mais no sábado: 4 de 9 compras." or null. */
  whenHeadline: string | null;
  /** Where the money went, by description, biggest first. */
  merchants: Merchant[];
  entries: Transaction[];
};

/** One category of the dashboard's month: its days and where it was spent. Recurring charges stay out, as in the dashboard. */
export function categoryDetail(dashboard: MonthDashboard, current: Transaction[], categoryKeyToShow: string, fixedIds: Set<number>): CategoryDetail {
  const txs = current
    .filter((t) => t.direction === 'out' && !fixedIds.has(t.id) && dayOf(t) <= dashboard.daysPassed && categoryKey(t) === categoryKeyToShow)
    .sort((a, b) => b.occurredAt - a.occurredAt || b.id - a.id);
  const cents = sum(txs);
  const perDay = Array<number>(dashboard.totalDays).fill(0);
  for (const t of txs) perDay[dayOf(t) - 1] += t.amountCents;
  const spending = perDay.filter((c) => c > 0).sort((a, b) => a - b);
  const q = (p: number) => spending[Math.min(spending.length - 1, Math.floor(p * spending.length))];
  const level = (c: number): 0 | 1 | 2 | 3 | 4 => (c <= 0 ? 0 : c <= q(0.25) ? 1 : c <= q(0.5) ? 2 : c <= q(0.75) ? 3 : 4);

  const counts = Array<number>(7).fill(0);
  for (const t of txs) counts[new Date(t.occurredAt).getDay()]++;
  const top = counts.indexOf(Math.max(...counts));
  const whenHeadline =
    txs.length >= 3 && counts.filter((c) => c === counts[top]).length === 1
      ? `Mais ${top === 0 || top === 6 ? 'no' : 'na'} ${WEEKDAYS[top]}: ${counts[top]} de ${txs.length} ${txs.length === 1 ? 'compra' : 'compras'}.`
      : null;

  const by = new Map<string, Merchant>();
  for (const t of txs) {
    const m = by.get(key(t.description)) ?? { description: t.description, count: 0, cents: 0, lastAt: 0 };
    m.count++;
    m.cents += t.amountCents;
    m.lastAt = Math.max(m.lastAt, t.occurredAt);
    by.set(key(t.description), m);
  }

  return {
    key: categoryKeyToShow,
    name: txs[0]?.category ?? (categoryKeyToShow === '' ? NO_CATEGORY : (dashboard.categories.find((c) => c.key === categoryKeyToShow)?.name ?? '')),
    uncategorized: categoryKeyToShow === '',
    cents,
    count: txs.length,
    avgCents: txs.length ? Math.round(cents / txs.length) : 0,
    share: dashboard.dailyCents ? cents / dashboard.dailyCents : 0,
    days: perDay.map((c, i) => ({ cents: c, future: i + 1 > dashboard.daysPassed, level: level(c) })),
    firstWeekday: dashboard.firstWeekday,
    whenHeadline,
    merchants: [...by.values()].sort((a, b) => b.cents - a.cents || b.count - a.count),
    entries: txs,
  };
}

/** The recurring charges of [current] as of [now], to hand to `categoryDetail`. */
export function fixedIdsOf(current: Transaction[], previous: Transaction[], older: Transaction[]): Set<number> {
  const out = (txs: Transaction[]) => txs.filter((t) => t.direction === 'out');
  return recurringIds(out(current), out(previous), out(older));
}
