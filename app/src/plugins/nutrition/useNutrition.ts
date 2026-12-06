import { useCallback, useEffect, useState } from 'react';
import { addDays, clock, dayKey } from '@/core/dates';
import { onChanged } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { dayView, weekView, type DayView, type WeekView } from './stats';
import {
  activatePlan,
  daysEnding,
  deleteEntry,
  deleteOwnFood,
  discardDraft,
  editOwnFood,
  draftPlan,
  endPlan,
  entriesBetween,
  listOwnFoods,
  mealsOn,
  planOn,
  updateEntry,
  recentMeals,
  type PlanInput,
} from './store';
import { correctQuantity, repeatEntries } from './tools';
import type { Entry, Food, Plan, Serving } from './types';

export type NutritionData = {
  day: DayView;
  week: WeekView;
  /** The plan in use today, and a draft waiting for "Salvar plano". */
  plan: Plan | null;
  draft: Plan | null;
  /** The person's own foods, by name (ADR 0016). */
  foods: Food[];
};

/**
 * Everything the Nutrição screen shows: the chosen day, the seven days that
 * end on [weekEnd], today's plan and the draft. Reloads when `nutrition` data
 * changes (a tool or this screen wrote).
 */
export function useNutrition(ctx: PluginContext) {
  const today = dayKey(Date.now());
  const [day, setDay] = useState(today);
  const [weekEnd, setWeekEnd] = useState(today);
  const [data, setData] = useState<NutritionData | null>(null);

  const reload = useCallback(async () => {
    const days = daysEnding(weekEnd, 7);
    const [entries, weekEntries, meals, dayPlan, plan, draft, foods] = await Promise.all([
      entriesBetween(ctx.db, day, day),
      entriesBetween(ctx.db, days[0], days[6]),
      mealsOn(ctx.db, day),
      planOn(ctx.db, day),
      planOn(ctx.db, dayKey(Date.now())),
      draftPlan(ctx.db),
      listOwnFoods(ctx.db),
    ]);
    const plans = await Promise.all(days.map((d) => planOn(ctx.db, d)));
    setData({
      day: dayView(day, entries, meals, dayPlan?.goals ?? null),
      week: weekView(
        days.map((d, i) => ({ day: d, entries: weekEntries.filter((e) => e.day === d), goals: plans[i]?.goals ?? null })),
        dayKey(Date.now()),
      ),
      plan,
      draft,
      foods,
    });
  }, [ctx, day, weekEnd]);

  useEffect(() => {
    reload();
    return onChanged('nutrition', reload);
  }, [reload]);

  const changed = () => ctx.notifyChanged();

  return {
    data,
    reload,
    today,
    day,
    weekEnd,
    /** Picks the day shown on Hoje; never past today. */
    showDay: (d: string) => setDay(d > today ? today : d),
    /** Walks the week strip a week back or forth; the day shown moves with it, never past today. */
    shiftWeek: (by: number) => {
      const end = (d: string) => (addDays(d, by * 7) > today ? today : addDays(d, by * 7));
      setWeekEnd(end);
      setDay(end);
    },
    deleteEntry: async (id: number) => {
      await deleteEntry(ctx.db, id);
      changed();
    },
    /** Deletes a whole meal (its page's "Apagar"). */
    deleteEntries: async (entries: Entry[]) => {
      for (const e of entries) await deleteEntry(ctx.db, e.id);
      changed();
    },
    /** Moves a whole meal to another one of the day (its page's "Mover"). */
    moveEntries: async (entries: Entry[], meal: string) => {
      for (const e of entries) await updateEntry(ctx.db, { ...e, meal });
      changed();
    },
    recentMeals: (meal: string) => recentMeals(ctx.db, meal, day),
    /** Saves a corrected item; the reason when the quantity can't be recomputed. */
    correct: async (entry: Entry, change: { grams: number | null; units: number | null; meal: string }): Promise<string | null> => {
      const next = correctQuantity(entry, change);
      if (typeof next === 'string') return next;
      await updateEntry(ctx.db, { ...next, meal: change.meal });
      changed();
      return null;
    },
    repeat: async (items: Entry[], meal: string) => {
      const meals = await mealsOn(ctx.db, day);
      const time = day === today ? clock(Date.now()) : (meals.find((m) => m.name === meal)?.time ?? '12:00');
      await repeatEntries(ctx, items, day, meal, time, Date.now());
    },
    /** "Salvar plano": the only way a draft starts to count, from today. */
    saveDraft: async (draftId: number) => {
      await activatePlan(ctx.db, { draftId }, today, Date.now());
      changed();
    },
    discardDraft: async () => {
      await discardDraft(ctx.db);
      changed();
    },
    saveGoals: async (input: PlanInput) => {
      await activatePlan(ctx.db, { manual: input }, today, Date.now());
      changed();
    },
    /** Renames a food or changes its serving; the reason when the name is taken. */
    editFood: async (food: Food, change: { name: string; serving: Serving | null }): Promise<string | null> => {
      const r = await editOwnFood(ctx.db, Number(food.ref.replace('user:', '')), change);
      if (typeof r === 'string') return r;
      changed();
      return null;
    },
    deleteFood: async (food: Food) => {
      await deleteOwnFood(ctx.db, Number(food.ref.replace('user:', '')));
      changed();
    },
    deletePlan: async () => {
      await endPlan(ctx.db, today);
      changed();
    },
  };
}

export type Nutrition = ReturnType<typeof useNutrition>;
