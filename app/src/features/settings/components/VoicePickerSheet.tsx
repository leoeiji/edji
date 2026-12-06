import { useEffect, useMemo, useState } from 'react';
import type { SpeechModel } from '@/core/speech';
import { Button, Chip, ListItem, Mark, Row, Sheet, Stack, Tag, Text, TextField } from '@/ui';
import type { Voice } from '../useVoice';

type Props = { voice: Voice; onClose(): void; onPick(model: string, voice: string): void };

const MAX_SHOWN = 40;

/** Any speech model on OpenRouter (ADR 0024), then one of its voices. */
export function VoicePickerSheet({ voice, onClose, onPick }: Props) {
  const { state, loadModels } = voice;
  const [query, setQuery] = useState('');
  const [model, setModel] = useState<SpeechModel | null>(null);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (!state.models && !state.loadingModels) loadModels();
  }, [state.models, state.loadingModels, loadModels]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (state.models ?? []).filter((m) => !q || m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)).slice(0, MAX_SHOWN);
  }, [state.models, query]);

  if (model) {
    return (
      <Sheet title={model.name} onClose={onClose}>
        <Text variant="caption" color="muted">
          {model.portuguese === false ? 'Esse modelo não diz que fala português.' : 'Escolha a voz.'}
        </Text>
        {model.voices.length > 0 ? (
          <Row wrap gap="xs">
            {model.voices.map((v) => (
              <Chip key={v} label={v} selected={v === state.config.cloudVoice && model.id === state.config.cloudModel} onPress={() => onPick(model.id, v)} />
            ))}
          </Row>
        ) : (
          <Stack gap="xs">
            <TextField accessibilityLabel="Id da voz" placeholder="Id da voz (vazio = padrão do modelo)" value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} />
            <Button label="Usar essa voz" onPress={() => onPick(model.id, typed.trim())} />
          </Stack>
        )}
        <Button label="Voltar aos modelos" role="text" onPress={() => setModel(null)} />
      </Sheet>
    );
  }

  return (
    <Sheet title="Voz na nuvem" onClose={onClose}>
      <TextField accessibilityLabel="Buscar modelo de voz" placeholder="Buscar modelo" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} />
      {state.loadingModels && <Text variant="body">Buscando os modelos de voz…</Text>}
      {state.modelsError && (
        <Text variant="body" color="danger">
          Não deu para listar: {state.modelsError}
        </Text>
      )}
      {shown.map((m) => (
        <ListItem
          key={m.id}
          title={m.name}
          detail={m.id}
          detailLines={1}
          leading={m.id === state.config.cloudModel ? <Mark state="done" /> : undefined}
          trailing={m.portuguese ? <Tag label="pt-BR" tone="strong" /> : undefined}
          onPress={() => setModel(m)}
        />
      ))}
    </Sheet>
  );
}
