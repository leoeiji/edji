import { useState } from 'react';
import type { PluginContext } from '@/core/plugin';
import { ListItem, MonthSpeech, Screen, Section, Text } from '@/ui';
import { CategoryEditor } from './components/CategoryEditor';
import { CategoryPicker } from './components/CategoryPicker';
import { ChangesCard } from './components/ChangesCard';
import { MonthCalendar } from './components/MonthCalendar';
import { SmallThingsCard } from './components/SmallThingsCard';
import { SplitCard } from './components/SplitCard';
import { TransactionRow } from './components/TransactionRow';
import { MIN_COVERAGE } from './insights';
import { formatBRL, monthName, monthOnly } from './money';
import type { CategoryWithCount, Transaction } from './transaction';
import { useFinance } from './useFinance';

/**
 * A month of spending told as facts computed on the device (no model): what
 * changed against the same days of last month, whether it was buying more
 * often or paying more, each day, and small things that add up. Then the
 * entries, where tapping one picks its category, and the categories.
 */
export function FinanceView({ ctx }: { ctx: PluginContext }) {
  const f = useFinance(ctx);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [editing, setEditing] = useState<CategoryWithCount | null>(null);
  const [day, setDay] = useState<number | null>(null);

  const { data, story } = f;
  if (!data || !story) return null;
  const prevName = monthOnly(data.month === 1 ? 12 : data.month - 1);
  const dayEntries = day === null ? [] : data.transactions.filter((tx) => new Date(tx.occurredAt).getDate() === day);
  const hasSpending = story.spentCents > 0;

  const changeMonth = (go: () => void) => {
    setDay(null);
    go();
  };

  return (
    <Screen onRefresh={f.reload}>
      <MonthSpeech
        month={monthName(data.year, data.month)}
        headline={story.headline}
        sub={story.sub}
        stats={[
          { label: 'Gastos', value: formatBRL(story.spentCents) },
          { label: 'Entradas', value: formatBRL(data.inCents), strong: true },
        ]}
        canGoNext={!f.isCurrent}
        onPrevious={() => changeMonth(f.previousMonth)}
        onNext={() => changeMonth(f.nextMonth)}
      />

      {hasSpending && story.coverage < 1 && (
        <Text variant="caption" color="muted">
          {Math.floor(story.coverage * 100)}% dos gastos têm categoria.
          {!story.showCategories && ` As análises por categoria aparecem a partir de ${Math.round(MIN_COVERAGE * 100)}%.`} Toque num registro ou
          diga “Edji, categoriza meus gastos”.
        </Text>
      )}

      {story.changes && story.showCategories && (
        <Section title="O que mudou" headline={story.changes.headline} lead={`Contra os mesmos dias de ${prevName}.`}>
          <ChangesCard rows={story.changes.rows} />
        </Section>
      )}

      {story.split && (
        <Section
          title="Mais vezes ou mais caro?"
          headline={story.split.headline}
          lead="Um gasto sobe porque você comprou mais vezes ou porque cada compra ficou mais cara. Saber qual mostra onde cortar."
        >
          <SplitCard rows={story.split.rows} />
        </Section>
      )}

      {hasSpending && (
        <Section title="Dia a dia" headline={story.calendar.headline}>
          <MonthCalendar days={story.calendar.days} firstWeekday={story.calendar.firstWeekday} selected={day} onSelect={setDay} />
          {day === null || dayEntries.length === 0 ? (
            <Text variant="caption" color="muted">
              {day === null ? 'Toque num dia para ver o que saiu.' : `Nada registrado no dia ${day}.`}
            </Text>
          ) : (
            dayEntries.map((tx) => <TransactionRow key={tx.id} tx={tx} onPress={() => setPicking(tx)} />)
          )}
        </Section>
      )}

      {(story.small.length > 0 || story.recurring.items.length > 0) && (
        <Section title="Pequenos que somam" headline="Separados parecem pouco. Somados no ano, não.">
          <SmallThingsCard small={story.small} recurring={story.recurring} />
        </Section>
      )}

      <Section title="Registros">
        {data.transactions.length === 0 ? (
          <Text>
            Nada registrado neste mês. Fale com o Edji, ex.: “gastei 30 reais no almoço”, ou peça uma rotina que registre as notificações do seu
            banco.
          </Text>
        ) : (
          data.transactions.map((tx) => <TransactionRow key={tx.id} tx={tx} onPress={() => setPicking(tx)} />)
        )}
      </Section>

      <Section
        title="Categorias"
        lead={data.categories.length ? 'Toque numa categoria para renomear, juntar com outra ou apagar.' : 'Nenhuma ainda. Crie tocando num registro.'}
      >
        {data.categories.length > 0 &&
          data.categories.map((c) => (
            <ListItem
              key={c.id}
              title={c.name}
              titleLines={1}
              onPress={() => setEditing(c)}
              trailing={
                <Text variant="caption" color="muted">
                  {c.count === 1 ? '1 registro' : `${c.count} registros`}
                </Text>
              }
            />
          ))}
      </Section>

      {picking && (
        <CategoryPicker
          tx={picking}
          categories={data.categories}
          onClose={() => setPicking(null)}
          onPick={async (target, name) => {
            const result = await f.categorize(target, name);
            if (!result.ok) return result.reason;
            setPicking(null);
            return null;
          }}
        />
      )}
      {editing && (
        <CategoryEditor
          category={editing}
          onClose={() => setEditing(null)}
          onRename={async (to) => {
            const result = await f.renameCategory(editing.name, to);
            if (!result.ok) return result.reason;
            setEditing(null);
            return null;
          }}
          onDelete={async () => {
            await f.deleteCategory(editing.id);
            setEditing(null);
          }}
        />
      )}
    </Screen>
  );
}
