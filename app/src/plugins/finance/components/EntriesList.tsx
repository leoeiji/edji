import { BackLink, Text } from '@/ui';
import type { Transaction } from '../transaction';
import { TransactionRow } from './TransactionRow';

/** Every entry of the month, newest first; tapping one picks its category. */
export function EntriesList({ transactions, onBack, onPick }: { transactions: Transaction[]; onBack(): void; onPick(tx: Transaction): void }) {
  return (
    <>
      <BackLink label="Gastos" onPress={onBack} />
      <Text variant="title">Registros</Text>
      {transactions.length === 0 ? (
        <Text color="muted">Nada registrado neste mês.</Text>
      ) : (
        transactions.map((tx) => <TransactionRow key={tx.id} tx={tx} onPress={() => onPick(tx)} />)
      )}
    </>
  );
}
