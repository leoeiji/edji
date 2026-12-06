import { useState } from 'react';
import { Actions, Button, Stack, Text, TextField } from '@/ui';

type KeyProps = { initial?: string; onSave(key: string): Promise<void> };

/** The OpenRouter key. Saving an empty field disconnects OpenRouter. */
export function OpenRouterForm({ initial = '', onSave }: KeyProps) {
  const [key, setKey] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await onSave(key);
    setBusy(false);
  };
  return (
    <Stack gap="sm">
      <TextField label="Chave de API" value={key} onChangeText={setKey} secret placeholder="sk-or-..." autoCapitalize="none" autoCorrect={false} />
      <Text variant="caption" color="muted">
        Cobra por uso, no seu saldo do OpenRouter. Também é a chave que a memória usa para buscar por sentido.
      </Text>
      <Actions>
        <Button label="Salvar" loading={busy} disabled={!key.trim()} onPress={save} />
      </Actions>
    </Stack>
  );
}

type LocalProps = { initialUrl?: string; initialKey?: string; onSave(url: string, key: string): Promise<void> };

/** An OpenAI-compatible server in the person's network (Ollama, LM Studio). */
export function LocalServerForm({ initialUrl = '', initialKey = '', onSave }: LocalProps) {
  const [url, setUrl] = useState(initialUrl);
  const [key, setKey] = useState(initialKey);
  const [busy, setBusy] = useState(false);
  const valid = /^https?:\/\/\S+$/.test(url.trim());
  const save = async () => {
    setBusy(true);
    await onSave(url, key);
    setBusy(false);
  };
  return (
    <Stack gap="sm">
      <TextField
        label="Endereço"
        value={url}
        onChangeText={setUrl}
        placeholder="http://192.168.0.10:11434/v1"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        hint="O endereço da API compatível com OpenAI, terminando em /v1."
      />
      <TextField label="Chave (opcional)" value={key} onChangeText={setKey} secret autoCapitalize="none" autoCorrect={false} />
      <Actions>
        <Button label="Salvar" loading={busy} disabled={!valid} onPress={save} />
      </Actions>
    </Stack>
  );
}
