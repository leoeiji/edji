import { useEffect, useMemo, useState } from 'react';
import { STT_CLOUD_ENGINE } from '@/core/transcription';
import { Actions, Button, ListItem, Mark, Sheet, Text, TextField } from '@/ui';
import type { Stt } from '../useStt';

const MAX_SHOWN = 40;

const mark = (on: boolean) => (on ? <Mark state="done" /> : undefined);

/**
 * Who transcribes the voice session (ADR 0026): the automatic choice of
 * before, one recognizer of the phone, or a model on OpenRouter that falls
 * back to the phone on any failure.
 */
export function ListenSheet({ stt, openRouter, onClose, onPickCloud }: { stt: Stt; openRouter: boolean; onClose(): void; onPickCloud(): void }) {
  const { state, save } = stt;
  const { engine, cloudModel } = state.config;
  const cloud = engine === STT_CLOUD_ENGINE;

  return (
    <Sheet title="Ouvir" onClose={onClose}>
      <Text variant="caption" color="muted">
        Quem transcreve o que você diz na conversa por voz.
      </Text>
      <Text variant="label">No celular</Text>
      <ListItem title="Automático" detail="Reconhecimento no aparelho; se faltar, o app de voz do celular" leading={mark(!engine)} onPress={() => save({ engine: '' })} />
      {state.recognizers.map((r) => (
        <ListItem key={r.name} title={r.label} detail="Do app instalado" leading={mark(engine === r.name)} onPress={() => save({ engine: r.name })} />
      ))}
      <Text variant="label">Na nuvem</Text>
      <ListItem
        title="OpenRouter"
        detail={openRouter ? cloudModel || 'Escolha o modelo' : 'Conecte o OpenRouter primeiro'}
        detailColor={openRouter ? 'muted' : 'danger'}
        detailLines={2}
        leading={mark(cloud)}
        onPress={openRouter ? onPickCloud : undefined}
      />
      {cloud && (
        <Text variant="caption" color="muted">
          Sua voz gravada vai ao OpenRouter. Sem rede, ou se demorar mais de 6 segundos, o mesmo áudio é transcrito no celular.
        </Text>
      )}
    </Sheet>
  );
}

/** The warning before audio leaves the phone for the first time in a choice. */
export function ListenCloudSheet({ onClose, onAccept }: { onClose(): void; onAccept(): void }) {
  return (
    <Sheet
      title="Transcrever na nuvem?"
      onClose={onClose}
      footer={
        <Actions>
          <Button label="Agora não" role="text" onPress={onClose} />
          <Button label="Escolher modelo" onPress={onAccept} />
        </Actions>
      }
    >
      <Text variant="body">Até aqui, sua voz nunca saiu do celular. Na nuvem:</Text>
      <Text variant="body">• O áudio do que você diz vai ao OpenRouter e a quem faz o modelo.</Text>
      <Text variant="body">• Enquanto você fala, aparece só “Ouvindo…”; o texto chega quando você para.</Text>
      <Text variant="body">• Se a nuvem falhar ou demorar, o celular transcreve o mesmo áudio.</Text>
    </Sheet>
  );
}

/** Any transcription model on OpenRouter that takes WAV. */
export function TranscriptionPickerSheet({ stt, onClose, onPick }: { stt: Stt; onClose(): void; onPick(model: string): void }) {
  const { state, loadModels } = stt;
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!state.models && !state.loadingModels) loadModels();
  }, [state.models, state.loadingModels, loadModels]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (state.models ?? []).filter((m) => !q || m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)).slice(0, MAX_SHOWN);
  }, [state.models, query]);

  return (
    <Sheet title="Transcrição na nuvem" onClose={onClose}>
      <TextField accessibilityLabel="Buscar modelo de transcrição" placeholder="Buscar modelo" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} />
      {state.loadingModels && <Text variant="body">Buscando os modelos de transcrição…</Text>}
      {state.modelsError && (
        <Text variant="body" color="danger">
          Não deu para listar: {state.modelsError}
        </Text>
      )}
      {state.models?.length === 0 && <Text variant="body">O OpenRouter não listou nenhum modelo de transcrição.</Text>}
      {shown.map((m) => (
        <ListItem
          key={m.id}
          title={m.name}
          detail={m.id}
          detailLines={1}
          leading={mark(m.id === state.config.cloudModel)}
          onPress={() => onPick(m.id)}
        />
      ))}
    </Sheet>
  );
}
