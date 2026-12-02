import { useState } from 'react';
import { emitChanged, OPEN_CHAT } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { Button, Screen, Segmented } from '@/ui';
import { DayTab } from './components/DayTab';
import { EditItemSheet } from './components/EditItemSheet';
import { MealDetail } from './components/MealDetail';
import { PlanTab } from './components/PlanTab';
import { RepeatSheet } from './components/RepeatSheet';
import { ReportSheet } from './components/ReportSheet';
import { WeekTab } from './components/WeekTab';
import type { Entry } from './types';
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
  const [editing, setEditing] = useState<Entry | null>(null);
  const [reporting, setReporting] = useState(false);
  const { data } = n;
  if (!data) return null;
  const row = openMeal ? data.day.rows.find((r) => r.meal === openMeal) : null;
  const detail = row && row.entries.length > 0;
  // Hoje's one main button stays pinned while the meals scroll under it.
  const tell = !detail && tab === 'day' ? <Button full label="Contar o que comi" onPress={() => emitChanged(OPEN_CHAT)} accessibilityHint="Abre uma conversa nova com o Edji" /> : undefined;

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
