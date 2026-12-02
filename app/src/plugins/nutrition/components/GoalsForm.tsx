import { useState } from 'react';
import { Button, Card, Stack, Text, TextField } from '@/ui';
import { MAX_GOAL } from '../nutrients';
import { DEFAULT_MEALS, NUTRIENT_LABEL, NUTRIENTS, type Goals, type Plan } from '../types';
import type { PlanInput } from '../store';

type Props = { current: Plan | null; onSave(input: PlanInput): void; onCancel(): void };

/** "1.860" or "12,5" → number, or null when empty or out of range. */
function parse(text: string, max: number): number | null | 'bad' {
  const t = text.trim().replace(/\./g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : 'bad';
}

/**
 * Metas à mão: only what the person types counts; the Edji never computes
 * goals. Saving starts a plan from today with these goals and the current
 * plan's meals (or the default ones); earlier days keep theirs.
 */
export function GoalsForm({ current, onSave, onCancel }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(NUTRIENTS.map((k) => [k, current?.goals[k] != null ? String(current.goals[k]).replace('.', ',') : ''])),
  );
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const goals = {} as Goals;
    for (const k of NUTRIENTS) {
      const v = parse(values[k] ?? '', MAX_GOAL[k]!);
      if (v === 'bad') return setError(`${NUTRIENT_LABEL[k]}: número inválido.`);
      goals[k] = v;
    }
    if (NUTRIENTS.every((k) => goals[k] === null)) return setError('Preencha pelo menos uma meta.');
    onSave({ label: 'Metas à mão', goals, meals: current?.meals.length ? current.meals : DEFAULT_MEALS, notes: current?.notes ?? [] });
  };
  return (
    <Stack gap="lg">
      <Text variant="title">Quais são suas metas?</Text>
      <Text variant="caption" color="muted">
        Só o que você preencher entra na conta. O Edji não calcula metas.
      </Text>
      <Card gap="md">
        {NUTRIENTS.map((k) => (
          <TextField
            key={k}
            onCard
            label={k === 'kcal' ? 'Energia (kcal)' : k === 'fiber' ? 'Fibra, mínimo (g)' : `${NUTRIENT_LABEL[k]} (g)`}
            placeholder="Sem meta"
            keyboardType="decimal-pad"
            value={values[k]}
            onChangeText={(v) => setValues((s) => ({ ...s, [k]: v }))}
          />
        ))}
      </Card>
      {error && <Text color="danger">{error}</Text>}
      <Button full label="Salvar metas" onPress={save} />
      <Button full role="secondary" label="Cancelar" onPress={onCancel} />
    </Stack>
  );
}
