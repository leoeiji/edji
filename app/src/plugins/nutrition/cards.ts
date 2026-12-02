import { shortDay } from '@/core/dates';
import type { ComponentSpec, Surface } from '@/core/a2ui/types';
import { buildSurface } from '@/core/a2ui/validate';
import { formatAmount } from './components/format';
import { describe } from './nutrients';
import type { DayView, MealRow } from './stats';
import { NUTRIENTS, type Entry, type Goals, type Nutrients } from './types';

/**
 * The Nutrição components for chat screens (ADR 0016), without their
 * drawing (`chatComponents.ts` adds it): only this plugin's tools use them,
 * and the model never sees them. Props are small literals; the drawing
 * computes the rest (bar lengths), the same way as on the plugin's screen.
 */

export type SummaryProps = { total: Nutrients; goals: Goals | null; kcalNote?: string };
/** A day's meal as one line: what was eaten joined in [items], empty when nothing was logged. */
export type MealLine = { meal: string; time: string | null; items: string; kcal: number | null; goalKcal: number | null };
export type MealsProps = { rows: MealLine[] };
export type MealItem = { name: string; detail: string; kcal: number | null };
export type MealProps = { meal: string; time: string | null; items: MealItem[] };

const MAX_NUMBER = 100_000;
const MAX_ROWS = 12;
const MAX_MEAL = 40;
const MAX_ITEMS_TEXT = 120;
const MAX_ITEM = 80;

/** Cut to [max] with "…": the builders run after a write, so their props must always fit the specs. */
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

class Invalid extends Error {}
const number = (v: unknown, what: string): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_NUMBER) return v;
  throw new Invalid(`${what} deve ser um número de 0 a ${MAX_NUMBER}`);
};
const string = (v: unknown, max: number, what: string, empty = false): string => {
  if (typeof v === 'string' && v.length <= max && (empty || v.trim())) return v;
  throw new Invalid(`${what} deve ser um texto de até ${max} caracteres`);
};
const optional = (v: unknown, max: number, what: string) => (v === null || v === undefined ? null : string(v, max, what));
const list = (v: unknown, what: string): unknown[] => {
  if (Array.isArray(v) && v.length <= MAX_ROWS) return v;
  throw new Invalid(`${what} deve ser uma lista de até ${MAX_ROWS}`);
};
const object = (v: unknown, what: string): Record<string, unknown> => {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  throw new Invalid(`${what} deve ser um objeto`);
};
const nutrients = (v: unknown, what: string): Nutrients =>
  Object.fromEntries(NUTRIENTS.map((k) => [k, number(object(v, what)[k], `${what}.${k}`)])) as Nutrients;

/** Runs a check that throws [Invalid]; its message is the reason. */
function checked<P extends object>(read: () => P): P | string {
  try {
    return read();
  } catch (e) {
    if (e instanceof Invalid) return `${e.message}.`;
    throw e;
  }
}

const goalNote = (goals: Goals | null) => (goals ? `; metas: ${describe(goals).replace('Fibra', 'Fibra mín.')}` : '');

/** The kcal and the bars of macros and fiber against the goals, as on Hoje. */
export const SUMMARY: ComponentSpec<SummaryProps> = {
  type: 'nutrition.Summary',
  validate: (raw) =>
    checked(() => {
      const kcalNote = optional(raw.kcalNote, 60, 'kcalNote');
      return { total: nutrients(raw.total, 'total'), goals: raw.goals == null ? null : nutrients(raw.goals, 'goals'), ...(kcalNote ? { kcalNote } : {}) };
    }),
  text: (p) => `Total: ${describe(p.total)}${goalNote(p.goals)}.`,
};

/** Every meal of a day, one line each, as on Hoje but read-only. */
export const MEALS: ComponentSpec<MealsProps> = {
  type: 'nutrition.Meals',
  validate: (raw) =>
    checked(() => ({
      rows: list(raw.rows, 'rows').map((r, i) => {
        const row = object(r, `rows.${i}`);
        return {
          meal: string(row.meal, MAX_MEAL, 'meal'),
          time: optional(row.time, 5, 'time'),
          items: string(row.items ?? '', MAX_ITEMS_TEXT, 'items', true),
          kcal: number(row.kcal, 'kcal'),
          goalKcal: number(row.goalKcal, 'goalKcal'),
        };
      }),
    })),
  text: (p) => p.rows.map((r) => `${r.meal}: ${r.items || 'nada anotado'}${r.items && r.kcal !== null ? ` (${formatAmount(r.kcal)} kcal)` : ''}`).join('\n'),
};

/** One meal with its items: what was just logged. */
export const MEAL: ComponentSpec<MealProps> = {
  type: 'nutrition.Meal',
  validate: (raw) =>
    checked(() => ({
      meal: string(raw.meal, MAX_MEAL, 'meal'),
      time: optional(raw.time, 5, 'time'),
      items: list(raw.items, 'items').map((r, i) => {
        const item = object(r, `items.${i}`);
        return { name: string(item.name, MAX_ITEM, 'name'), detail: string(item.detail ?? '', MAX_ITEM, 'detail', true), kcal: number(item.kcal, 'kcal') };
      }),
    })),
  text: (p) =>
    [`${p.meal}${p.time ? ` ${p.time}` : ''}`, ...p.items.map((i) => `${i.name}${i.detail ? ` (${i.detail})` : ''}: ${i.kcal === null ? '—' : `${formatAmount(i.kcal)} kcal`}`)].join(
      '\n',
    ),
};

export const NUTRITION_SPECS = [SUMMARY, MEALS, MEAL];

/** "100 g · 4 colheres · porção suposta". */
export function entryQuantity(e: Entry): string {
  const parts = [e.grams !== null ? `${formatAmount(e.grams)} g` : null, e.portion, e.assumed ? 'porção suposta' : null, e.source === 'estimate' ? 'estimado' : null];
  return parts.filter(Boolean).join(' · ') || 'sem quantidade';
}

/** The rows of a day as lines, for Hoje and for the chat. */
export function mealLines(rows: MealRow[]): MealLine[] {
  return rows.slice(0, MAX_ROWS).map((r) => ({
    meal: clip(r.meal, MAX_MEAL),
    time: r.time,
    items: clip(r.entries.map((e) => e.name).join(', '), MAX_ITEMS_TEXT),
    kcal: r.entries.length ? (r.total.kcal ?? 0) : null,
    goalKcal: r.goalKcal,
  }));
}

/** `nutrition.day`: the day's numbers, then its meals. */
export function daySurface(v: DayView): Surface {
  return buildSurface(
    `dia_${v.day}`,
    [
      { id: 'root', component: 'Column', children: ['title', 'summary', 'meals'] },
      { id: 'title', component: 'Text', text: shortDay(v.day), variant: 'title' },
      { id: 'summary', component: 'nutrition.Summary', props: { total: v.total, goals: v.goals } },
      { id: 'meals', component: 'nutrition.Meals', props: { rows: mealLines(v.rows) } },
    ],
    NUTRITION_SPECS,
  );
}

/** `nutrition.log`: what was just logged, then the day's numbers with it. */
export function logSurface(meal: string, saved: Entry[], v: DayView): Surface {
  const goal = v.goals?.kcal ?? null;
  const time = saved.map((e) => e.time).sort()[0] ?? null;
  const items: MealItem[] = saved.slice(0, MAX_ROWS).map((e) => ({ name: clip(e.name, MAX_ITEM), detail: clip(entryQuantity(e), MAX_ITEM), kcal: e.nutrients.kcal }));
  return buildSurface(
    `anotado_${saved[0]?.id ?? 0}`,
    [
      { id: 'root', component: 'Column', children: ['meal', 'summary'] },
      { id: 'meal', component: 'nutrition.Meal', props: { meal: clip(meal, MAX_MEAL), time, items } },
      {
        id: 'summary',
        component: 'nutrition.Summary',
        props: { total: v.total, goals: v.goals, kcalNote: goal !== null ? `no dia, de ${formatAmount(goal)} kcal` : 'kcal no dia' },
      },
    ],
    NUTRITION_SPECS,
  );
}
