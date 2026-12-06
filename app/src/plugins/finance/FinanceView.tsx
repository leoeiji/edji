import { useState } from 'react';
import type { PluginContext } from '@/core/plugin';
import { Icon, ListItem, Row, Screen, Section, Text, ValueRow } from '@/ui';
import { BiggestList } from './components/BiggestList';
import { CategoryBreakdown } from './components/CategoryBreakdown';
import { CategoryDetailView } from './components/CategoryDetailView';
import { CategoryEditor } from './components/CategoryEditor';
import { CategoryList } from './components/CategoryList';
import { CategoryPicker } from './components/CategoryPicker';
import { DaySheet } from './components/DaySheet';
import { EntriesList } from './components/EntriesList';
import { MonthPulse } from './components/MonthPulse';
import { WhenCard } from './components/WhenCard';
import { categoryDetail, dayDetail } from './insights';
import { formatBRL } from './money';
import type { CategoryWithCount, Transaction } from './transaction';
import { useFinance } from './useFinance';

/** What the screen shows: the month, one category of it, all its entries or the categories. */
type Page = { kind: 'month' } | { kind: 'category'; key: string } | { kind: 'entries' } | { kind: 'categories' };

const MONTH: Page = { kind: 'month' };

/**
 * The month on its own (issue #21, Figma 5f): the pulse of each day, where the
 * money went and on which days, the fixed charges, when it goes out and the
 * biggest purchases, computed on the device with no model and never compared
 * with other months. A bar opens the day; a category opens its own page. The
 * entries and the categories have their own pages.
 */
export function FinanceView({ ctx }: { ctx: PluginContext }) {
  const f = useFinance(ctx);
  const [page, setPage] = useState<Page>(MONTH);
  const [day, setDay] = useState<number | null>(null);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [editing, setEditing] = useState<CategoryWithCount | null>(null);

  const { data, dashboard: d } = f;
  if (!data || !d) return null;

  const changeMonth = (go: () => void) => {
    setDay(null);
    setPage(MONTH);
    go();
  };
  const pick = (tx: Transaction) => {
    setDay(null);
    setPicking(tx);
  };
  const order = d.categories.map((c) => c.key);

  const sheets = (
    <>
      {day !== null && (
        <DaySheet
          detail={dayDetail(d, data.transactions, day)}
          year={data.year}
          month={data.month}
          order={order}
          canGoBack={day > 1}
          canGoNext={day < d.daysPassed}
          onMove={(by) => setDay(day + by)}
          onPick={pick}
          onClose={() => setDay(null)}
        />
      )}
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
    </>
  );

  if (page.kind !== 'month') {
    return (
      <Screen onRefresh={f.reload}>
        {page.kind === 'category' ? (
          <CategoryDetailView
            detail={categoryDetail(d, data.transactions, page.key, f.fixedIds)}
            month={data.month}
            isCurrent={d.isCurrent}
            daysPassed={d.daysPassed}
            onBack={() => setPage(MONTH)}
            onPick={pick}
          />
        ) : page.kind === 'entries' ? (
          <EntriesList transactions={data.transactions} onBack={() => setPage(MONTH)} onPick={pick} />
        ) : (
          <CategoryList categories={data.categories} onBack={() => setPage(MONTH)} onEdit={setEditing} />
        )}
        {sheets}
      </Screen>
    );
  }

  const hasSpending = d.spentCents > 0;
  const link = (title: string, count: number, to: Page) => (
    <ListItem
      title={title}
      onPress={() => setPage(to)}
      trailing={
        <Row gap="sm">
          <Text variant="caption" color="muted">
            {count}
          </Text>
          <Icon name="right" />
        </Row>
      }
    />
  );

  return (
    <Screen onRefresh={f.reload}>
      <MonthPulse
        dashboard={d}
        month={data.month}
        selected={day}
        canGoNext={!f.isCurrent}
        onPrevious={() => changeMonth(f.previousMonth)}
        onNext={() => changeMonth(f.nextMonth)}
        onSelectDay={setDay}
      />
      {hasSpending ? (
        <Text variant="caption" color="muted">
          Toque numa barra para abrir o dia.
        </Text>
      ) : (
        <Text>
          Nada registrado neste mês. Fale com o Edji, ex.: “gastei 30 reais no almoço”, ou peça uma rotina que registre as notificações do seu banco.
        </Text>
      )}

      {d.categories.length > 0 && (
        <Section title="Para onde foi" headline={d.categoriesHeadline}>
          <CategoryBreakdown
            categories={d.categories}
            daysPassed={d.daysPassed}
            onOpen={(c) => setPage({ kind: 'category', key: c.key })}
            onCategorize={() => setPage({ kind: 'category', key: '' })}
          />
        </Section>
      )}

      {d.fixed.length > 0 && (
        <Section title="Fixos do mês" footnote="Se repetem todo mês com o mesmo valor. Ficam fora das barras e das categorias para não achatar o resto.">
          {d.fixed.map((x) => (
            <ValueRow key={`${x.description}-${x.day}`} label={`${x.description} · dia ${x.day}`} value={formatBRL(x.cents)} />
          ))}
        </Section>
      )}

      {d.dailyCents > 0 && (
        <Section title="Quando você gasta" headline={d.weekdaysHeadline}>
          <WhenCard weekdays={d.weekdays} dayparts={d.dayparts} untimed={d.untimed} />
        </Section>
      )}

      {d.biggest.length > 0 && (
        <Section title="Maiores compras" card={false}>
          <BiggestList items={d.biggest} onPick={pick} />
        </Section>
      )}

      {link('Todos os registros', data.transactions.length, { kind: 'entries' })}
      {link('Categorias', data.categories.length, { kind: 'categories' })}
      {sheets}
    </Screen>
  );
}
