import { fold } from './foods';
import { OUTSIDE_PLAN, type PlanMeal } from './types';

/** Minutes since midnight of "HH:MM", or null. */
export function minutesOf(time: string | null | undefined): number | null {
  const m = typeof time === 'string' ? time.trim().match(/^(\d{1,2}):(\d{2})$/) : null;
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2])];
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** "HH:MM" from minutes since midnight. */
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** What people call a meal → a word found in plan meal names. */
const KEYWORDS: [RegExp, string][] = [
  [/\b(cafe|desjejum|cafe da manha)\b/, 'cafe'],
  [/\balmoc/, 'almoc'],
  [/\bjant/, 'jant'],
  [/\bceia\b/, 'ceia'],
  [/\b(lanche|merenda)\b/, 'lanche'],
  [/\b(pre|pos)[ -]?treino\b/, 'treino'],
];

/** How far from a meal's time something eaten still counts as that meal, when nobody named one. */
const NEAR_MINUTES = 120;

/**
 * Which meal of the day [said] (and [time], HH:MM) means, among [meals] (the
 * plan's, in order, or the defaults). The exact name wins; a word like
 * "lanche" matching several meals picks the one nearest in time; nothing
 * named picks the meal within two hours; anything else is "Fora do plano".
 */
export function resolveMeal(said: string | null | undefined, time: string | null, meals: PlanMeal[]): string {
  const at = minutesOf(time);
  const nearest = (list: PlanMeal[]) => {
    if (at === null) return list[0];
    return [...list].sort((a, b) => dist(a) - dist(b))[0];
  };
  const dist = (m: PlanMeal) => {
    const t = minutesOf(m.time);
    return at === null || t === null ? Number.MAX_SAFE_INTEGER : Math.abs(t - at);
  };
  const s = fold(said ?? '');
  if (s) {
    if (s === fold(OUTSIDE_PLAN)) return OUTSIDE_PLAN;
    const exact = meals.find((m) => fold(m.name) === s);
    if (exact) return exact.name;
    const key = KEYWORDS.find(([re]) => re.test(s))?.[1];
    const found = meals.filter((m) => fold(m.name).includes(key ?? s));
    if (found.length) return nearest(found).name;
    return OUTSIDE_PLAN;
  }
  if (at === null) return OUTSIDE_PLAN;
  const close = meals.filter((m) => dist(m) <= NEAR_MINUTES);
  return close.length ? nearest(close).name : OUTSIDE_PLAN;
}

/** The rows of a day, in order: the plan's meals, then "Fora do plano". */
export function dayRows(meals: PlanMeal[]): string[] {
  return [...meals.map((m) => m.name), OUTSIDE_PLAN];
}
