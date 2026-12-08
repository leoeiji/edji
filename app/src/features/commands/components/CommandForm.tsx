import { useState } from 'react';
import { expandPrompt, MAX_COMMAND_DESCRIPTION, MAX_COMMAND_PROMPT } from '@/core/commands';
import { cleanCommand, validateCommand } from '@/core/userCommands';
import { Actions, Button, Confirm, Text, TextField, useBackHandler } from '@/ui';

export type CommandDraft = { name: string; description: string; prompt: string };

type Props = {
  initial: CommandDraft;
  /** `true` when editing: the name is fixed. */
  editing: boolean;
  /** Names that can't be used: the actions, the plugins' and the person's other commands. */
  taken: string[];
  onCancel(): void;
  /** Resolves with a reason when the save failed. */
  onSave(draft: CommandDraft): Promise<string | null>;
  onDelete?(): void | Promise<void>;
};

/** Create or edit a command of the person's: name, what it does and the text the agent receives. */
export function CommandForm({ initial, editing, taken, onCancel, onSave, onDelete }: Props) {
  useBackHandler(onCancel); // Android's back is Cancelar
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<CommandDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const clean = cleanCommand(draft);

  const save = async () => {
    const invalid = validateCommand(clean, taken);
    if (invalid) return setError(invalid);
    setSaving(true);
    const reason = await onSave(clean);
    setSaving(false);
    if (reason) setError(reason);
  };

  return (
    <>
      <Text variant="title">{editing ? `Editar /${initial.name}` : 'Novo comando'}</Text>
      {!editing && <TextField label="Nome" hint="Sem a barra. Letras minúsculas, números e _." value={draft.name} onChangeText={(name) => set({ name })} maxLength={25} autoCapitalize="none" mono />}
      <TextField label="Quando usar" hint="Uma frase, como aparece na lista." value={draft.description} onChangeText={(description) => set({ description })} maxLength={MAX_COMMAND_DESCRIPTION} />
      <TextField
        label="Texto"
        hint="O pedido que o Edji recebe. Escreva $ARGUMENTS onde entra o que você digitar depois do nome."
        value={draft.prompt}
        onChangeText={(prompt) => set({ prompt })}
        maxLength={MAX_COMMAND_PROMPT}
        multiline
        mono
        minHeight={140}
      />
      {clean.name && clean.prompt && (
        <Text variant="caption" color="muted">
          {`No chat: /${clean.name}${clean.prompt.includes('$ARGUMENTS') ? ' exemplo' : ''}\nO Edji recebe: ${expandPrompt(clean.prompt, 'exemplo')}`}
        </Text>
      )}
      {error && (
        <Text accessibilityRole="alert" color="danger">
          {error}
        </Text>
      )}
      <Actions>
        <Button role="secondary" label="Cancelar" onPress={onCancel} />
        <Button label="Salvar" onPress={save} loading={saving} />
      </Actions>
      {editing && onDelete && <Confirm label="Apagar comando" question={`Apagar /${initial.name}?`} onConfirm={onDelete} />}
    </>
  );
}
