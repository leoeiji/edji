import { dayRows } from './meals';
import { sum, tidy } from './nutrients';
import { NUTRIENTS, OUTSIDE_PLAN, type Entry, type Goals, type Nutrient, type Nutrients, type PlanMeal } from './types';

/** One row of a day: a meal of the plan, or "Fora do plano". Rows exist even when empty: the screen never moves. */
export type MealRow = {
  meal: string;
  /** The plan's time for it, or null ("Fora do plano"). */
  planTime: string | null;
  /** When the first item was eaten, or null when nothing was logged. */
  time: string | null;
  entries: Entry[];
  total: Nutrients;
  /** The plan's estimate for this meal, when there is a plan. */
  goalKcal: number | null;
};

export type DayView = { day: string; rows: MealRow[]; total: Nutrients; partial: Nutrient[]; goals: Goals | null; logged: boolean };

/**
 * A day as the screen and `nutrition.day` show it: every meal of [meals] in
 * order, then "Fora do plano", each with its items. An item logged under a
 * meal the plan no longer has goes to "Fora do plano", so nothing disappears.
 */
export function dayView(day: string, entries: Entry[], meals: PlanMeal[], goals: Goals | null): DayView {
  const names = dayRows(meals);
  const rows: MealRow[] = names.map((meal) => {
    const plan = meals.find((m) => m.name === meal);
    const mine = entries.filter((e) => e.meal === meal || (meal === OUTSIDE_PLAN && !names.includes(e.meal)));
    return {
      meal,
      planTime: plan?.time ?? null,
      time: mine.length ? mine.map((e) => e.time).sort()[0] : null,
      entries: mine,
      total: sum(mine.map((e) => e.nutrients)).total,
      goalKcal: plan?.kcal ?? null,
    };
  });
  const { total, partial } = sum(entries.map((e) => e.nutrients));
  return { day, rows, total, partial, goals, logged: entries.length > 0 };
}

export type WeekDay = { day: string; total: Nutrients; logged: boolean; closed: boolean; goals: Goals | null };

export type WeekView = {
  days: WeekDay[];
  /** Days that ended (before today) and have something logged: the only ones averaged. */
  closedDays: number;
  average: Nutrients;
  /** Sum of the kcal goal minus what was logged, over closed days with a kcal goal. Negative: above the goal. */
  balance: { goal: number; logged: number; value: number; days: number } | null;
};

/**
 * The week's numbers. Only closed days count: today is still open and a day
 * with nothing logged is a forgotten day, not a zero (it would pull the
 * average down and look like room to eat).
 */
export function weekView(days: { day: string; entries: Entry[]; goals: Goals | null }[], today: string): WeekView {
  const list: WeekDay[] = days.map((d) => {
    const logged = d.entries.length > 0;
    return { day: d.day, total: sum(d.entries.map((e) => e.nutrients)).total, logged, closed: logged && d.day < today, goals: d.goals };
  });
  const closed = list.filter((d) => d.closed);
  const average = { ...sum(closed.map((d) => d.total)).total };
  for (const k of NUTRIENTS) {
    const known = closed.filter((d) => d.total[k] !== null);
    average[k] = known.length ? known.reduce((s, d) => s + d.total[k]!, 0) / known.length : null;
  }
  const withGoal = closed.filter((d) => d.goals?.kcal != null && d.total.kcal !== null);
  const goal = withGoal.reduce((s, d) => s + d.goals!.kcal!, 0);
  const logged = withGoal.reduce((s, d) => s + d.total.kcal!, 0);
  return {
    days: list,
    closedDays: closed.length,
    average: tidy(average),
    balance: withGoal.length ? { goal: Math.round(goal), logged: Math.round(logged), value: Math.round(goal - logged), days: withGoal.length } : null,
  };
}

/** Where a bar ends, from 0 to 1: the goal sits at 0.8, so going past it shows without changing the layout. */
export const GOAL_AT = 0.8;
export function barShare(value: number | null, goal: number | null): number {
  if (value === null || value <= 0) return 0;
  if (goal === null || goal <= 0) return 0;
  return Math.min(1, (value / goal) * GOAL_AT);
}

/**
 * What is left for today, for "quanto falta de proteína?": goal minus logged,
 * per nutrient with a goal. Fiber is a minimum, so it "falta" until reached;
 * the others only report how far past they are, never a scolding.
 */
export function remaining(total: Nutrients, goals: Goals | null): string {
  if (!goals) return 'Sem plano, sem metas: só a soma do dia.';
  const parts: string[] = [];
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ','));
  for (const k of NUTRIENTS) {
    const g = goals[k];
    if (g === null) continue;
    const got = total[k] ?? 0;
    const unit = k === 'kcal' ? 'kcal' : 'g';
    const name = { kcal: 'energia', protein: 'proteína', carbs: 'carboidrato', fat: 'gordura', fiber: 'fibra (mínimo)' }[k];
    const left = Math.round((g - got) * 10) / 10;
    if (left > 0) parts.push(`faltam ${fmt(left)} ${unit} de ${name}`);
    else if (k === 'fiber') parts.push('fibra mínima atingida');
    else parts.push(left === 0 ? `${name} na meta` : `${name} passou ${fmt(-left)} ${unit}`);
  }
  return parts.length ? `${parts.join('; ')}.` : 'O plano não tem metas.';
}

/** A meal row of the diary (Figma 5i · A1): logged, the next one the plan expects, or still empty. */
export type DiaryRow = MealRow & { state: 'logged' | 'next' | 'empty' };

/**
 * The meals the diary lists: the plan's meals in order, plus "Fora do plano"
 * only when something is in it. On today, the first empty meal after the
 * last one logged is the next one; other days have none.
 */
export function diaryRows(view: DayView, isToday: boolean): DiaryRow[] {
  const rows = view.rows.filter((r) => r.meal !== OUTSIDE_PLAN || r.entries.length > 0);
  const lastLogged = rows.reduce((at, r, i) => (r.entries.length ? i : at), -1);
  const next = isToday ? rows.findIndex((r, i) => i > lastLogged && !r.entries.length && r.meal !== OUTSIDE_PLAN) : -1;
  return rows.map((r, i) => ({ ...r, state: r.entries.length ? 'logged' : i === next ? 'next' : 'empty' }));
}

/** "1.860 kcal · 5 refeições · desde 10 nov": the plan in one line, for the diary's plan row. */
export function planLine(plan: { goals: Goals; meals: PlanMeal[]; startsOn: string | null }): string {
  const fmt = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const since = plan.startsOn ? `desde ${Number(plan.startsOn.slice(8, 10))} ${months[Number(plan.startsOn.slice(5, 7)) - 1]}` : null;
  const meals = plan.meals.length ? `${plan.meals.length} ${plan.meals.length === 1 ? 'refeição' : 'refeições'}` : null;
  return [plan.goals.kcal !== null ? `${fmt(plan.goals.kcal)} kcal` : 'sem meta de kcal', meals, since].filter(Boolean).join(' · ');
}
