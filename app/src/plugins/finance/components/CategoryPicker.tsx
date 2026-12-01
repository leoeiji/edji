import { useState } from 'react';
import { Button, Chip, Row, Segmented, Sheet, Text, TextField } from '@/ui';
import type { CategoryTarget } from '../tools';
import { MAX_CATEGORY_LENGTH, type Category, type Transaction } from '../transaction';

type Props = {
  tx: Transaction;
  categories: Category[];
  onClose(): void;
  /** Returns an error to show, or null when done. */
  onPick(target: CategoryTarget, name: string | null): Promise<string | null>;
};

type Scope = 'description' | 'entry';

const SCOPES: { key: Scope; label: string }[] = [
  { key: 'description', label: 'Todos desta descrição' },
  { key: 'entry', label: 'Só este registro' },
];

/** Puts an entry (or every entry with its description) in a category, creates one, or takes it out of any. */
export function CategoryPicker({ tx, categories, onClose, onPick }: Props) {
  const [scope, setScope] = useState<Scope>('description');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const target: CategoryTarget = scope === 'entry' ? { id: tx.id } : { description: tx.description };
  const pick = async (name: string | null) => setError(await onPick(target, name));
  const create = () => {
    if (newName.trim()) pick(newName);
  };

  return (
    <Sheet title={tx.description} onClose={onClose}>
      <Segmented kind="choice" options={SCOPES} value={scope} onChange={setScope} />
      <Text variant="caption" color="muted">
        {scope === 'entry' ? 'Os outros registros não mudam.' : 'Vale para os registros já anotados e para os próximos com essa descrição.'}
      </Text>
      <Row wrap>
        {categories.map((c) => (
          <Chip key={c.id} label={c.name} selected={c.id === tx.categoryId} onPress={() => pick(c.name)} />
        ))}
        {tx.categoryId !== null && <Chip label="Sem categoria" selected={false} onPress={() => pick(null)} />}
      </Row>
      <Row>
        <TextField
          grow
          value={newName}
          onChangeText={setNewName}
          placeholder={categories.length ? 'Nova categoria' : 'Primeira, ex.: Mercado'}
          maxLength={MAX_CATEGORY_LENGTH}
          returnKeyType="done"
          onSubmitEditing={create}
          accessibilityLabel="Nova categoria"
        />
        <Button label="Criar" onPress={create} disabled={!newName.trim()} />
      </Row>
      {error && <Text color="danger">{error}</Text>}
    </Sheet>
  );
}
