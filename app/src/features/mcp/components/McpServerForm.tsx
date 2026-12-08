import { useState } from 'react';
import { Actions, Button, Stack, Text, TextField, useBackHandler } from '@/ui';

export type ServerDraft = { name: string; url: string; token: string; clientId: string; clientSecret: string; scopes: string };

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
      <TextField
        label="Client ID do login (opcional)"
        hint={
          <Text variant="caption" color="muted">
            Só para servidores que não deixam o Edji se registrar sozinho, como o Gmail. Crie um cliente OAuth do tipo Desktop no seu projeto.
          </Text>
        }
        value={draft.clientId}
        onChangeText={set('clientId')}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={editing ? 'Deixe vazio para manter o atual' : 'xxxx.apps.googleusercontent.com'}
      />
      <TextField
        label="Client secret do login"
        value={draft.clientSecret}
        onChangeText={set('clientSecret')}
        secret
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={editing ? 'Deixe vazio para manter o atual' : 'Opcional'}
      />
      <TextField
        label="Escopos do login"
        hint={
          <Text variant="caption" color="muted">
            Separados por espaço; no Google, "gmail.modify" já vale. Vazio usa os do servidor (no Gmail: ler, modificar e compor).
          </Text>
        }
        value={draft.scopes}
        onChangeText={set('scopes')}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Opcional"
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
