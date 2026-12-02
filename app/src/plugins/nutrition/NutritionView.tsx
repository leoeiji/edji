import { useState } from 'react';
import { emitChanged, OPEN_CHAT } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { Button, Screen, Segmented } from '@/ui';
import { DayTab } from './components/DayTab';
import { EditFoodSheet } from './components/EditFoodSheet';
import { EditItemSheet } from './components/EditItemSheet';
import { FoodsTab } from './components/FoodsTab';
import { MealDetail } from './components/MealDetail';
import { PlanTab } from './components/PlanTab';
import { RepeatSheet } from './components/RepeatSheet';
import { ReportSheet } from './components/ReportSheet';
import { WeekTab } from './components/WeekTab';
import type { Entry, Food } from './types';
import { useNutrition } from './useNutrition';

type Tab = 'day' | 'week' | 'plan' | 'foods';
const TABS = [
  { key: 'day', label: 'Hoje' },
  { key: 'week', label: 'Semana' },
  { key: 'plan', label: 'Plano' },
  { key: 'foods', label: 'Alimentos' },
] as const;

/**
 * Nutrição: Hoje, Semana, Plano and Alimentos. The dashboards never change shape (the
 * same blocks in the same place, whatever the state); only the numbers do.
 * Logging happens by talking to the Edji; the screen reads, repeats, deletes
 * and is the only place a plan is saved.
 */
export function NutritionView({ ctx }: { ctx: PluginContext }) {
  const n = useNutrition(ctx);
  const [tab, setTab] = useState<Tab>('day');
  const [openMeal, setOpenMeal] = useState<string | null>(null);
  const [repeating, setRepeating] = useState<string | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [reporting, setReporting] = useState(false);
  const [food, setFood] = useState<Food | null>(null);
  const { data } = n;
  if (!data) return null;
  const row = openMeal ? data.day.rows.find((r) => r.meal === openMeal) : null;
  const detail = row && row.entries.length > 0;
  // Hoje's and Alimentos' one main button stays pinned while the list scrolls under it; both talk to the Edji.
  const chat = { onPress: () => emitChanged(OPEN_CHAT), accessibilityHint: 'Abre uma conversa nova com o Edji' };
  const tell = detail ? undefined : tab === 'day' ? <Button full label="Contar o que comi" {...chat} /> : tab === 'foods' ? <Button full label="Cadastrar alimento" {...chat} /> : undefined;

  return (
    <Screen onRefresh={n.reload} footer={tell}>
      {detail ? (
        <MealDetail day={data.day.day} row={row} onBack={() => setOpenMeal(null)} onEdit={setEditing} />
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
              onReport={() => setReporting(true)}
              onOpenDay={(d) => {
                n.showDay(d);
                setTab('day');
              }}
            />
          )}
          {tab === 'foods' && <FoodsTab foods={data.foods} onOpen={setFood} />}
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
      {reporting && <ReportSheet db={ctx.db} onClose={() => setReporting(false)} />}
      {food && (
        <EditFoodSheet
          food={food}
          onClose={() => setFood(null)}
          onDelete={async () => {
            await n.deleteFood(food);
            setFood(null);
          }}
          onSave={async (change) => {
            const problem = await n.editFood(food, change);
            if (!problem) setFood(null);
            return problem;
          }}
        />
      )}
      {editing && (
        <EditItemSheet
          entry={editing}
          meals={data.day.rows.map((r) => r.meal)}
          onClose={() => setEditing(null)}
          onDelete={async () => {
            await n.deleteEntry(editing.id);
            setEditing(null);
          }}
          onSave={async (change) => {
            const problem = await n.correct(editing, change);
            if (!problem) setEditing(null);
            return problem;
          }}
        />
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
