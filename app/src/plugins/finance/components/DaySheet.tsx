import { StyleSheet, View } from 'react-native';
import { clock } from '@/core/dates';
import { radius, space, useTheme } from '@/theme';
import { IconButton, ListItem, Row, Sheet, Stack, Text } from '@/ui';
import type { DayDetail } from '../insights';
import { dayTitle, formatBRL } from '../money';
import type { Transaction } from '../transaction';
import { shadeOf } from './shades';

type Props = {
  detail: DayDetail;
  year: number;
  month: number;
  /** Category names by size in the month, so a category keeps its shade from the dashboard. */
  order: string[];
  canGoBack: boolean;
  canGoNext: boolean;
  onMove(by: -1 | 1): void;
  onPick(tx: Transaction): void;
  onClose(): void;
};

const BAR = 12;

/** One day of the month: what went out, split by category, and its entries by time. ‹ › walk the days. */
export function DaySheet({ detail, year, month, order, canGoBack, canGoNext, onMove, onPick, onClose }: Props) {
  const t = useTheme();
  const shade = (key: string) => shadeOf(Math.max(0, order.indexOf(key)));
  return (
    <Sheet onClose={onClose}>
      <Row gap="xs">
        <Text variant="label" color="muted" grow>
          {dayTitle(year, month, detail.day)}
        </Text>
        <IconButton role="bare" size={36} icon="left" label="Dia anterior" onPress={() => onMove(-1)} disabled={!canGoBack} />
        <IconButton role="bare" size={36} icon="right" label="Próximo dia" onPress={() => onMove(1)} disabled={!canGoNext} />
      </Row>
      <Stack gap="xs">
        <Text variant="title" tabular>
          {formatBRL(detail.outCents)}
        </Text>
        {detail.note && (
          <Text variant="caption" color="muted">
            {detail.note}
          </Text>
        )}
      </Stack>
      {detail.outCents > 0 && (
        <View style={styles.stack} accessibilityLabel={detail.categories.map((c) => `${c.name} ${formatBRL(c.cents)}`).join(', ')}>
          {detail.categories.map((c) => (
            <View
              key={c.key}
              style={[
                { flex: c.cents, height: BAR },
                c.uncategorized
                  ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.accent }
                  : { backgroundColor: t.accent, opacity: shade(c.key) },
              ]}
            />
          ))}
        </View>
      )}
      {detail.entries.map((tx) => (
        <ListItem
          key={tx.id}
          leading={
            <Text variant="caption" color="muted" tabular style={styles.time}>
              {clock(tx.occurredAt)}
            </Text>
          }
          title={tx.description}
          titleLines={1}
          detail={
            <Row gap="xs">
              {tx.direction === 'out' && (
                <View
                  style={[
                    styles.key,
                    tx.categoryId === null
                      ? { borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent }
                      : { backgroundColor: t.accent, opacity: shade(String(tx.categoryId)) },
                  ]}
                />
              )}
              <Text variant="caption" color="muted">
                {tx.direction === 'in' ? 'Entrada' : (tx.category ?? 'Sem categoria')}
              </Text>
            </Row>
          }
          trailing={
            <Text variant="label" tabular>
              {tx.direction === 'in' ? '+' : '−'}
              {formatBRL(tx.amountCents)}
            </Text>
          }
          onPress={() => onPick(tx)}
          accessibilityHint="Escolher a categoria"
        />
      ))}
      <Text variant="caption" color="muted">
        {detail.entries.length ? 'Toque num registro para trocar a categoria.' : 'Nada registrado neste dia.'}
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stack: { flexDirection: 'row', gap: 2, borderRadius: BAR / 2, overflow: 'hidden', marginBottom: space.xs },
  time: { width: 40 },
  key: { width: 8, height: 8, borderRadius: radius.corner / 3 },
});
