import { useState } from 'react';
import { Button, Confirm, Icon, ListItem, Sheet, Stack, Text, TextField } from '@/ui';
import { describe } from '../nutrients';
import type { Entry } from '../types';
import { formatAmount } from './format';

type Props = {
  entry: Entry;
  /** The day's rows, in order: the plan's meals and "Fora do plano". */
  meals: string[];
  onSave(change: { grams: number | null; units: number | null; meal: string }): Promise<string | null>;
  onDelete(): void;
  onClose(): void;
};

/** "150" or "1,5" → number, or null when empty. */
const parse = (text: string) => {
  const t = text.trim().replace(',', '.');
  return t ? Number(t) : null;
};

/**
 * Correcting one item: the quantity (recomputed from the numbers it was
 * logged with) and the meal it belongs to. Deleting asks in place.
 */
export function EditItemSheet({ entry, meals, onSave, onDelete, onClose }: Props) {
  const perUnit = entry.basis?.per === 'unit';
  const [qty, setQty] = useState(perUnit ? '' : entry.grams !== null ? String(entry.grams) : '');
  const [meal, setMeal] = useState(entry.meal);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const value = parse(qty);
    if (value !== null && !(value > 0)) return setError('Quantidade inválida.');
    const result = await onSave({ grams: perUnit ? null : value, units: perUnit ? value : null, meal });
    if (result) setError(result);
  };
  return (
    <Sheet title={entry.name} onClose={onClose} footer={<Button full label="Salvar" onPress={save} />}>
      <Stack gap="md">
        {entry.basis ? (
          <TextField
            label={perUnit ? 'Unidades' : 'Gramas'}
            keyboardType="decimal-pad"
            value={qty}
            onChangeText={setQty}
            hint={entry.portion ? `Anotado como ${entry.portion}${entry.assumed ? ', porção suposta' : ''}.` : undefined}
          />
        ) : (
          <Text variant="caption" color="muted">
            Estimado sem gramas: para mudar a quantidade, apague e conte de novo ao Edji.
          </Text>
        )}
        <Text variant="caption" color="muted">
          {entry.grams !== null ? `${formatAmount(entry.grams)} g · ` : ''}
          {describe(entry.nutrients)}
          {entry.source === 'estimate' ? '. Estimado.' : entry.source === 'taco' ? '. TACO.' : ''}
        </Text>
        <Text variant="label" color="muted">
          Refeição
        </Text>
        {meals.map((m) => (
          <ListItem key={m} title={m} onPress={() => setMeal(m)} trailing={m === meal ? <Icon name="check" /> : undefined} accessibilityLabel={`${m}${m === meal ? ', escolhida' : ''}`} />
        ))}
        {error && <Text color="danger">{error}</Text>}
        <Confirm label="Apagar" question={`Apagar ${entry.name}?`} onConfirm={onDelete} />
      </Stack>
    </Sheet>
  );
}
