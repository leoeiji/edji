import { useState } from 'react';
import { Button, Confirm, Row, Sheet, Text, TextField } from '@/ui';
import { MAX_CATEGORY_LENGTH, type CategoryWithCount } from '../transaction';

type Props = {
  category: CategoryWithCount;
  onClose(): void;
  /** Returns an error to show, or null when done. */
  onRename(to: string): Promise<string | null>;
  onDelete(): Promise<void>;
};

/** Renames a category (a name in use merges the two) or deletes it, keeping its entries. */
export function CategoryEditor({ category, onClose, onRename, onDelete }: Props) {
  const [name, setName] = useState(category.name);
  const [error, setError] = useState<string | null>(null);
  const changed = name.trim() !== '' && name.trim() !== category.name;
  const entries = category.count === 1 ? '1 registro' : `${category.count} registros`;
  const rename = async () => {
    if (changed) setError(await onRename(name));
  };

  return (
    <Sheet title={category.name} onClose={onClose}>
      <Text variant="caption" color="muted">
        {entries}. Usar o nome de outra categoria junta as duas.
      </Text>
      <Row>
        <TextField
          grow
          value={name}
          onChangeText={setName}
          maxLength={MAX_CATEGORY_LENGTH}
          returnKeyType="done"
          onSubmitEditing={rename}
          accessibilityLabel="Nome da categoria"
        />
        <Button label="Salvar" onPress={rename} disabled={!changed} />
      </Row>
      {error && <Text color="danger">{error}</Text>}
      <Confirm
        label="Apagar categoria"
        confirm="Apagar"
        question={`Apagar ${category.name}? ${category.count === 1 ? '1 registro fica' : `${category.count} registros ficam`} sem categoria; nenhum registro é apagado.`}
        onConfirm={onDelete}
      />
    </Sheet>
  );
}
