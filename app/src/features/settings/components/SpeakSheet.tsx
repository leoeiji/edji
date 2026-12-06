import { CLOUD_ENGINE } from '@/core/speech';
import { Button, ListItem, Mark, Sheet, Text } from '@/ui';
import type { Engine, Voice } from '../useVoice';
import { engineLabel } from './VoiceSettings';

type Props = { voice: Voice; openRouter: boolean; onClose(): void; onPickCloud(): void };

/**
 * Which voice reads the routines' notices aloud (ADR 0024): an engine of the
 * phone, offline, or a model on OpenRouter, which sends the text out and falls
 * back to the phone when it can't play in time.
 */
export function SpeakSheet({ voice, openRouter, onClose, onPickCloud }: Props) {
  const { state, save, preview } = voice;
  const { config, engines } = state;
  const cloud = config.engine === CLOUD_ENGINE;
  const choices: Engine[] = [{ name: '', label: 'Padrão do celular' }, ...engines];
  const mark = (on: boolean) => (on ? <Mark state="done" /> : undefined);

  return (
    <Sheet
      title="Fala"
      onClose={onClose}
      footer={<Button label="Tocar exemplo" role="secondary" onPress={preview} loading={state.previewing} disabled={cloud && !config.cloudModel} />}
    >
      <Text variant="caption" color="muted">
        A voz que lê os avisos das rotinas (“falar em voz alta”). Cada rotina diz onde fala: só no fone ou no carro, ou também no viva-voz.
      </Text>
      <Text variant="label">No celular</Text>
      {choices.map((e) => (
        <ListItem key={e.name || 'default'} title={e.label} detail="Sem rede" leading={mark(!cloud && config.engine === e.name)} onPress={() => save({ engine: e.name })} />
      ))}
      <Text variant="label">Na nuvem</Text>
      <ListItem
        title="OpenRouter"
        detail={openRouter ? (config.cloudModel ? `${config.cloudModel}${config.cloudVoice ? ` · ${config.cloudVoice}` : ''}` : 'Escolha o modelo e a voz') : 'Conecte o OpenRouter primeiro'}
        detailColor={openRouter ? 'muted' : 'danger'}
        detailLines={2}
        leading={mark(cloud)}
        onPress={openRouter ? onPickCloud : undefined}
      />
      {cloud && (
        <>
          <Text variant="caption" color="muted">
            Na nuvem, o texto de cada aviso (por exemplo, a mensagem que chegou) vai ao OpenRouter e a quem faz a voz, mesmo com você longe do
            celular. Sem rede, ou se demorar, fala a voz do celular abaixo.
          </Text>
          <ListItem title="Se a nuvem falhar" detail={engineLabel(engines, config.fallback)} onPress={() => save({ fallback: nextEngine(choices, config.fallback) })} />
        </>
      )}
      {state.previewNote && (
        <Text variant="caption" color="danger">
          {state.previewNote}
        </Text>
      )}
    </Sheet>
  );
}

/** Tapping the fallback steps through the phone's engines. */
function nextEngine(choices: Engine[], current: string): string {
  const i = choices.findIndex((e) => e.name === current);
  return choices[(i + 1) % choices.length].name;
}
