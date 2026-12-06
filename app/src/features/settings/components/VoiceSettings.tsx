import { useState } from 'react';
import { CLOUD_ENGINE } from '@/core/speech';
import { Button, ListItem, Mark, Section, Text } from '@/ui';
import type { Engine, Voice } from '../useVoice';
import { VoicePickerSheet } from './VoicePickerSheet';

type Props = { voice: Voice; openRouter: boolean };

/** The engine's name for the person; "" is the phone's default. */
export function engineLabel(engines: Engine[], name: string): string {
  if (!name) return 'Padrão do celular';
  return engines.find((e) => e.name === name)?.label ?? name;
}

/**
 * Which voice reads the routines' notices aloud (ADR 0024): an engine of the
 * phone, offline, or a model on OpenRouter, which sends the text out and falls
 * back to the phone when it can't play in time.
 */
export function VoiceSettings({ voice, openRouter }: Props) {
  const { state, save, preview } = voice;
  const { config, engines } = state;
  const [picking, setPicking] = useState(false);
  const cloud = config.engine === CLOUD_ENGINE;
  const choices: Engine[] = [{ name: '', label: 'Padrão do celular' }, ...engines];

  const pick = (name: string) => save({ engine: name });
  const mark = (on: boolean) => (on ? <Mark state="done" /> : undefined);

  return (
    <Section title="Voz">
      <Text variant="caption" color="muted">
        A voz que lê os avisos das rotinas (“falar em voz alta”). Cada rotina diz onde fala: só no fone ou no carro, ou também no viva-voz.
      </Text>
      {choices.map((e) => (
        <ListItem key={e.name || 'default'} title={e.label} detail="No celular, sem rede" leading={mark(!cloud && config.engine === e.name)} onPress={() => pick(e.name)} />
      ))}
      <ListItem
        title="Na nuvem (OpenRouter)"
        detail={openRouter ? (config.cloudModel ? `${config.cloudModel}${config.cloudVoice ? ` · ${config.cloudVoice}` : ''}` : 'Escolha o modelo e a voz') : 'Conecte o OpenRouter primeiro'}
        detailColor={openRouter ? 'muted' : 'danger'}
        leading={mark(cloud)}
        onPress={openRouter ? () => setPicking(true) : undefined}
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
      <Button label="Ouvir exemplo" role="secondary" onPress={preview} loading={state.previewing} disabled={cloud && !config.cloudModel} />
      {state.previewNote && (
        <Text variant="caption" color="danger">
          {state.previewNote}
        </Text>
      )}
      {picking && (
        <VoicePickerSheet
          voice={voice}
          onClose={() => setPicking(false)}
          onPick={(model, v) => {
            save({ engine: CLOUD_ENGINE, cloudModel: model, cloudVoice: v });
            setPicking(false);
          }}
        />
      )}
    </Section>
  );
}

/** Tapping the fallback steps through the phone's engines. */
function nextEngine(choices: Engine[], current: string): string {
  const i = choices.findIndex((e) => e.name === current);
  return choices[(i + 1) % choices.length].name;
}
