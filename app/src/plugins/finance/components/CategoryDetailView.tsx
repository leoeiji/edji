import { BackLink, ListItem, Section, Speech, Stack, Text } from '@/ui';
import type { CategoryDetail } from '../insights';
import { formatBRL, formatBRLRounded, monthOnly, shortWeekday } from '../money';
import type { Transaction } from '../transaction';
import { MonthCalendar } from './MonthCalendar';
import { TransactionRow } from './TransactionRow';

type Props = {
  detail: CategoryDetail;
  month: number;
  isCurrent: boolean;
  daysPassed: number;
  onBack(): void;
  onPick(tx: Transaction): void;
};

/** One category of the month: its total, the days it showed up, where it was spent and its entries. */
export function CategoryDetailView({ detail: c, month, isCurrent, daysPassed, onBack, onPick }: Props) {
  const name = monthOnly(month);
  return (
    <>
      <BackLink label="Gastos" onPress={onBack} />
      <Speech>
        <Text variant="label" color="onSpeechStrong">
          {c.name} · {name}
          {isCurrent ? ` até o dia ${daysPassed}` : ''}
        </Text>
        <Text variant="display" color="onSpeech" tabular>
          {formatBRLRounded(c.cents).replace('R$ ', 'R$ ')}
        </Text>
        <Text variant="caption" color="onSpeech">
          {c.count === 1 ? '1 compra' : `${c.count} compras`} · {formatBRLRounded(c.avgCents)} em média · {Math.round(c.share * 100)}% do dia a dia
        </Text>
      </Speech>

      {c.count > 0 && (
        <Section title="Quando" headline={c.whenHeadline} footnote="Mais escuro, mais gasto no dia.">
          <MonthCalendar
            firstWeekday={c.firstWeekday}
            today={isCurrent ? daysPassed : null}
            days={c.days.map((d, i) => ({
              day: i + 1,
              level: d.level,
              future: d.future,
              label: `Dia ${i + 1}${d.future ? ', ainda não chegou' : d.cents ? `, ${formatBRL(d.cents)}` : ', nada'}`,
            }))}
          />
        </Section>
      )}

      {c.merchants.length > 0 && (
        <Section title="Onde" card={false}>
          {c.merchants.map((m) => (
            <ListItem
              key={m.description}
              title={m.description}
              titleLines={1}
              detail={m.count === 1 ? `1 vez · ${shortWeekday(m.lastAt)}` : `${m.count} vezes · média ${formatBRL(Math.round(m.cents / m.count))}`}
              trailing={
                <Text variant="label" tabular>
                  {formatBRL(m.cents)}
                </Text>
              }
            />
          ))}
        </Section>
      )}

      <Section title={c.count === 1 ? 'O registro' : `Os ${c.count} registros`} card={false}>
        {c.entries.length === 0 ? (
          <Text color="muted">Nada nesta categoria no mês.</Text>
        ) : (
          <Stack gap="xs">
            {c.entries.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} onPress={() => onPick(tx)} />
            ))}
          </Stack>
        )}
      </Section>
    </>
  );
}
