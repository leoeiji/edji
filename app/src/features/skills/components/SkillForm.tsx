import { useState } from 'react';
import { cleanInput, validateSkillInput } from '@/core/skills/store';
import { MAX_SKILL_INSTRUCTIONS, MAX_SKILL_NAME, MAX_SKILL_WHEN } from '@/core/skills/types';
import { Actions, Button, SwitchItem, Text, TextField, useBackHandler } from '@/ui';

export type SkillDraft = { name: string; when: string; instructions: string; enabled: boolean };

type Props = {
  initial: SkillDraft;
  title: string;
  onCancel(): void;
  /** Resolves with a reason when the save failed. */
  onSave(draft: SkillDraft): Promise<string | null>;
};

/** Create or edit a user skill: name, when to use, instructions and the on switch. */
export function SkillForm({ initial, title, onCancel, onSave }: Props) {
  useBackHandler(onCancel); // Android's back is Cancelar
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<SkillDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = async () => {
    const invalid = validateSkillInput(cleanInput(draft));
    if (invalid) return setError(invalid);
    setSaving(true);
    const reason = await onSave(draft);
    setSaving(false);
    if (reason) setError(reason);
  };

  return (
    <>
      <Text variant="title">{title}</Text>
      <TextField label="Nome" value={draft.name} onChangeText={(name) => set({ name })} maxLength={MAX_SKILL_NAME} />
      <TextField
        label="Quando usar"
        hint="O agente lê só esta frase para decidir se carrega a skill. Diga o momento do pedido, não o conteúdo."
        value={draft.when}
        onChangeText={(when) => set({ when })}
        maxLength={MAX_SKILL_WHEN}
        multiline
        minHeight={84}
      />
      <TextField
        label="Instruções"
        value={draft.instructions}
        onChangeText={(instructions) => set({ instructions })}
        maxLength={MAX_SKILL_INSTRUCTIONS}
        multiline
        mono
        minHeight={200}
      />
      <SwitchItem title="Ligada" value={draft.enabled} onChange={(enabled) => set({ enabled })} label="Skill ligada" />
      {error && (
        <Text accessibilityRole="alert" color="danger">
          {error}
        </Text>
      )}
      <Actions>
        <Button role="secondary" label="Cancelar" onPress={onCancel} />
        <Button label="Salvar" onPress={save} loading={saving} />
      </Actions>
    </>
  );
}
