import { useState } from 'react';
import { Button, Confirm, Row, Sheet, Stack, Text, TextField } from '@/ui';
import { describe, scale } from '../nutrients';
import type { Food, Serving } from '../types';
import { foodLine } from './format';

type Props = {
  food: Food;
  onSave(change: { name: string; serving: Serving | null }): Promise<string | null>;
  onDelete(): void;
  onClose(): void;
};

/** "30" or "12,5" → number, or null when empty. */
const parse = (text: string) => {
  const t = text.trim().replace(',', '.');
  return t ? Number(t) : null;
};

/**
 * Correcting one of the person's foods: the name and the serving. The
 * numbers came from a label and change only with a new one, in the chat, so
 * nothing typed here can make them wrong. Deleting asks in place.
 */
export function EditFoodSheet({ food, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(food.name);
  const [servingName, setServingName] = useState(food.serving?.name ?? '');
  const [grams, setGrams] = useState(food.serving ? String(food.serving.grams).replace('.', ',') : '');
  const [error, setError] = useState<string | null>(null);
  const line = foodLine(food);
  const perServing = food.serving && food.basis === '100g' ? scale(food.nutrients, food.serving.grams / 100) : food.nutrients;
  const save = async () => {
    const g = parse(grams);
    if (!name.trim()) return setError('Falta o nome.');
    if (g !== null && !(g > 0 && g <= 2000)) return setError('Gramas da porção inválidas.');
    if (g === null && servingName.trim()) return setError('Faltam os gramas da porção.');
    const result = await onSave({ name: name.trim(), serving: g ? { name: servingName.trim() || 'porção', grams: g } : null });
    if (result) setError(result);
  };
  return (
    <Sheet title={food.name} onClose={onClose} footer={<Button full label="Salvar" onPress={save} />}>
      <Stack gap="md">
        <TextField label="Nome" value={name} onChangeText={setName} />
        <Row gap="sm" align="flex-start">
          <Stack grow>
            <TextField label="Porção" value={servingName} onChangeText={setServingName} placeholder="scoop" />
          </Stack>
          <Stack grow>
            <TextField label="Gramas" keyboardType="decimal-pad" value={grams} onChangeText={setGrams} placeholder="30" />
          </Stack>
        </Row>
        <Text variant="caption" color="muted">
          {`${line.per.charAt(0).toUpperCase()}${line.per.slice(1)}: ${describe(perServing)}. Para corrigir os números, mande outra foto no chat.`}
        </Text>
        {error && <Text color="danger">{error}</Text>}
        <Confirm label="Apagar" question={`Apagar ${food.name}? O que já foi anotado com ele continua.`} onConfirm={onDelete} />
      </Stack>
    </Sheet>
  );
}
