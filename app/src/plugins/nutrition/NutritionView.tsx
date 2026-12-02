import { useState } from 'react';
import type { PluginContext } from '@/core/plugin';
import { Screen, Segmented } from '@/ui';
import { DayTab } from './components/DayTab';
import { MealDetail } from './components/MealDetail';
import { PlanTab } from './components/PlanTab';
import { RepeatSheet } from './components/RepeatSheet';
import { WeekTab } from './components/WeekTab';
import { useNutrition } from './useNutrition';

type Tab = 'day' | 'week' | 'plan';
const TABS = [
  { key: 'day', label: 'Hoje' },
  { key: 'week', label: 'Semana' },
  { key: 'plan', label: 'Plano' },
] as const;

/**
 * Nutrição: Hoje, Semana and Plano. The dashboards never change shape (the
 * same blocks in the same place, whatever the state); only the numbers do.
 * Logging happens by talking to the Edji; the screen reads, repeats, deletes
 * and is the only place a plan is saved.
 */
export function NutritionView({ ctx }: { ctx: PluginContext }) {
  const n = useNutrition(ctx);
  const [tab, setTab] = useState<Tab>('day');
  const [openMeal, setOpenMeal] = useState<string | null>(null);
  const [repeating, setRepeating] = useState<string | null>(null);
  const { data } = n;
  if (!data) return null;
  const row = openMeal ? data.day.rows.find((r) => r.meal === openMeal) : null;

  return (
    <Screen onRefresh={n.reload}>
      {row && row.entries.length > 0 ? (
        <MealDetail day={data.day.day} row={row} onBack={() => setOpenMeal(null)} onDelete={(e) => n.deleteEntry(e.id)} />
      ) : (
        <>
          <Segmented options={TABS} value={tab} onChange={setTab} />
          {tab === 'day' && (
            <DayTab
              view={data.day}
              isToday={data.day.day === n.today}
              onShift={n.shiftDay}
              onOpen={(r) => (r.entries.length ? setOpenMeal(r.meal) : setRepeating(r.meal))}
            />
          )}
          {tab === 'week' && (
            <WeekTab
              week={data.week}
              isCurrent={n.weekEnd === n.today}
              onShift={n.shiftWeek}
              onOpenDay={(d) => {
                n.showDay(d);
                setTab('day');
              }}
            />
          )}
          {tab === 'plan' && (
            <PlanTab
              plan={data.plan}
              draft={data.draft}
              onSaveDraft={n.saveDraft}
              onDiscardDraft={n.discardDraft}
              onSaveGoals={n.saveGoals}
              onDeletePlan={n.deletePlan}
            />
          )}
        </>
      )}
      {repeating && (
        <RepeatSheet
          meal={repeating}
          load={n.recentMeals}
          onClose={() => setRepeating(null)}
          onRepeat={async (entries) => {
            await n.repeat(entries, repeating);
            setRepeating(null);
          }}
        />
      )}
    </Screen>
  );
}
