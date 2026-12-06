import { useState } from 'react';
import { Actions, Button, Stack, Text, TextField, useBackHandler } from '@/ui';

export type ServerDraft = { name: string; url: string; token: string };

type Props = {
  initial: ServerDraft;
  /** Shown under the token field: where to get one (the GitHub preset says which permissions). */
  tokenHint?: string;
  /** Editing keeps the saved token when the field is left empty. */
  editing: boolean;
  /** Returns a short reason it could not save, or null. */
  onSave(draft: ServerDraft): Promise<string | null>;
  onCancel(): void;
};

/** Name, https URL and token of an MCP server (ADR 0013). The token goes to the secure store, never to `edji.db`. */
export function McpServerForm({ initial, tokenHint, editing, onSave, onCancel }: Props) {
  useBackHandler(onCancel); // Android's back is Cancelar
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (field: keyof ServerDraft) => (value: string) => setDraft((d) => ({ ...d, [field]: value }));

  const save = async () => {
    setSaving(true);
    setError(await onSave(draft));
    setSaving(false);
  };

  return (
    <>
      <Text variant="title">{editing ? 'Editar servidor' : 'Novo servidor'}</Text>
      <TextField label="Nome" value={draft.name} onChangeText={set('name')} placeholder="GitHub" />
      <TextField
        label="Endereço"
        hint="Só servidores remotos, por https."
        value={draft.url}
        onChangeText={set('url')}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="https://..."
      />
      <TextField
        label="Token"
        hint={
          <Stack gap="xs">
            {tokenHint && (
              <Text variant="caption" color="muted">
                {tokenHint}
              </Text>
            )}
            <Text variant="caption" color="muted">
              Fica só no aparelho e vai apenas para esse servidor.
            </Text>
          </Stack>
        }
        value={draft.token}
        onChangeText={set('token')}
        secret
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={editing ? 'Deixe vazio para manter o atual' : 'Opcional'}
      />
      {error && (
        <Text accessibilityRole="alert" color="danger">
          {error}
        </Text>
      )}
      <Actions>
        <Button role="secondary" label="Cancelar" onPress={onCancel} />
        <Button label={editing ? 'Salvar' : 'Adicionar'} onPress={save} loading={saving} />
      </Actions>
    </>
  );
}
