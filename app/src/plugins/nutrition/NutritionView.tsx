import { useState } from 'react';
import type { PluginContext } from '@/core/plugin';
import { askEdji, emitChanged, OPEN_CHAT } from '@/core/events';
import { AskBar, Screen, Stack } from '@/ui';
import { DayNumbers } from './components/DayNumbers';
import { DiaryMeals } from './components/DiaryMeals';
import { EditFoodSheet } from './components/EditFoodSheet';
import { EditItemSheet } from './components/EditItemSheet';
import { FoodsPage } from './components/FoodsPage';
import { MealPage } from './components/MealPage';
import { PlanPage } from './components/PlanPage';
import { PlanRow } from './components/PlanRow';
import { RepeatSheet } from './components/RepeatSheet';
import { ReportSheet } from './components/ReportSheet';
import { WeekStrip } from './components/WeekStrip';
import { diaryRows } from './stats';
import type { Entry, Food } from './types';
import { useNutrition } from './useNutrition';

type Page = { kind: 'day' } | { kind: 'meal'; meal: string } | { kind: 'plan' } | { kind: 'foods' };

/**
 * Nutrição as a diary (Figma 06, 5i · direção A): one screen with the week
 * strip, the day's numbers in two lines and its meals, and, pinned at the
 * bottom, the plan row and the ask bar. A meal, the plan and Meus alimentos
 * open as property sheets in place. Logging happens by talking to the Edji;
 * the screen reads, corrects, repeats, deletes and is the only place a plan
 * is saved.
 */
export function NutritionView({ ctx }: { ctx: PluginContext }) {
  const n = useNutrition(ctx);
  const [page, setPage] = useState<Page>({ kind: 'day' });
  const [repeating, setRepeating] = useState<string | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [reporting, setReporting] = useState(false);
  const [food, setFood] = useState<Food | null>(null);
  const { data } = n;
  if (!data) return null;
  const meals = data.day.rows.map((r) => r.meal);
  const mealRow = page.kind === 'meal' ? data.day.rows.find((r) => r.meal === page.meal && r.entries.length > 0) : undefined;
  const home = () => setPage({ kind: 'day' });
  const onHome = page.kind === 'day' || (page.kind === 'meal' && !mealRow);

  return (
    <Screen
      onRefresh={n.reload}
      footer={
        onHome ? (
          <Stack gap="sm">
            <PlanRow plan={data.plan} draft={data.draft} onPress={() => setPage({ kind: 'plan' })} />
            <AskBar
              placeholder="Comi…, ou descreva"
              label="Contar ao Edji o que comeu"
              onSend={(text) => (text ? askEdji(text) : emitChanged(OPEN_CHAT))}
            />
          </Stack>
        ) : undefined
      }
    >
      {page.kind === 'meal' && mealRow ? (
        <MealPage
          day={data.day.day}
          row={mealRow}
          meals={meals}
          onBack={home}
          onEdit={setEditing}
          onMove={async (meal) => {
            await n.moveEntries(mealRow.entries, meal);
            home();
          }}
          onDelete={async () => {
            await n.deleteEntries(mealRow.entries);
            home();
          }}
        />
      ) : page.kind === 'plan' ? (
        <PlanPage
          plan={data.plan}
          draft={data.draft}
          foods={data.foods.length}
          onBack={home}
          onFoods={() => setPage({ kind: 'foods' })}
          onReport={() => setReporting(true)}
          onSaveDraft={n.saveDraft}
          onDiscardDraft={n.discardDraft}
          onSaveGoals={n.saveGoals}
          onDeletePlan={n.deletePlan}
        />
      ) : page.kind === 'foods' ? (
        <FoodsPage foods={data.foods} onBack={() => setPage({ kind: 'plan' })} onOpen={setFood} />
      ) : (
        <>
          <WeekStrip days={data.week.days} selected={data.day.day} isCurrent={n.weekEnd === n.today} onPick={n.showDay} onShift={n.shiftWeek} />
          <DayNumbers total={data.day.total} goals={data.day.goals} />
          <DiaryMeals
            rows={diaryRows(data.day, data.day.day === n.today)}
            onOpen={(r) => (r.entries.length ? setPage({ kind: 'meal', meal: r.meal }) : setRepeating(r.meal))}
          />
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
          meals={meals}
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
