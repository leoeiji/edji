import { useState } from 'react';
import { CLOUD_ENGINE } from '@/core/speech';
import { STT_CLOUD_ENGINE } from '@/core/transcription';
import { Icon, ListItem, Section, Text } from '@/ui';
import { replyLabel, useReplySpeech } from '../useReplySpeech';
import { sttLabel, type Stt } from '../useStt';
import type { Engine, Voice } from '../useVoice';
import { ListenCloudSheet, ListenSheet, TranscriptionPickerSheet } from './ListenSheet';
import { ReplySpeechSheet } from './ReplySpeechSheet';
import { SpeakSheet } from './SpeakSheet';
import { VoicePickerSheet } from './VoicePickerSheet';

type Props = { voice: Voice; stt: Stt; openRouter: boolean };

/** The engine's name for the person; "" is the phone's default. */
export function engineLabel(engines: Engine[], name: string): string {
  if (!name) return 'Padrão do celular';
  return engines.find((e) => e.name === name)?.label ?? name;
}

/** What "Fala" shows in the settings list. */
export function speakLabel(voice: Voice): string {
  const { config, engines } = voice.state;
  if (config.engine !== CLOUD_ENGINE) return engineLabel(engines, config.engine);
  if (!config.cloudModel) return 'Nuvem · escolha o modelo';
  return `Nuvem · ${config.cloudModel}${config.cloudVoice ? ` · ${config.cloudVoice}` : ''}`;
}

/** One sheet at a time: a modal over another one misbehaves on Android. */
type Open = 'speak' | 'reply' | 'speakCloud' | 'listen' | 'listenOptIn' | 'listenCloud' | null;

/**
 * The voice of the Edji, in its own group apart from the text models: how it
 * speaks (ADR 0024) and who listens in the voice session (ADR 0027). Each row
 * opens its own sheet, so the list stays short.
 */
export function VoiceSettings({ voice, stt, openRouter }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const reply = useReplySpeech();
  const close = () => setOpen(null);
  const chevron = <Icon name="right" size={20} color="muted" />;

  return (
    <Section title="Voz">
      <Text variant="caption" color="muted">
        Como o Edji fala os avisos das rotinas e quem transcreve o que você diz na conversa por voz.
      </Text>
      <ListItem title="Fala" detail={speakLabel(voice)} detailLines={1} trailing={chevron} onPress={() => setOpen('speak')} />
      <ListItem title="Resposta falada" detail={replyLabel(reply.config, reply.paired)} detailLines={1} trailing={chevron} onPress={() => setOpen('reply')} />
      <ListItem title="Ouvir" detail={sttLabel(stt.state)} detailLines={1} trailing={chevron} onPress={() => setOpen('listen')} />

      {open === 'speak' && <SpeakSheet voice={voice} openRouter={openRouter} onClose={close} onPickCloud={() => setOpen('speakCloud')} />}
      {open === 'reply' && <ReplySpeechSheet reply={reply} onClose={close} />}
      {open === 'speakCloud' && (
        <VoicePickerSheet
          voice={voice}
          onClose={() => setOpen('speak')}
          onPick={(model, v) => {
            voice.save({ engine: CLOUD_ENGINE, cloudModel: model, cloudVoice: v });
            setOpen('speak');
          }}
        />
      )}
      {open === 'listen' && (
        <ListenSheet
          stt={stt}
          openRouter={openRouter}
          onClose={close}
          // The warning comes every time the cloud is turned on, not only the first.
          onPickCloud={() => setOpen(stt.state.config.engine === STT_CLOUD_ENGINE ? 'listenCloud' : 'listenOptIn')}
        />
      )}
      {open === 'listenOptIn' && <ListenCloudSheet onClose={() => setOpen('listen')} onAccept={() => setOpen('listenCloud')} />}
      {open === 'listenCloud' && (
        <TranscriptionPickerSheet
          stt={stt}
          onClose={() => setOpen('listen')}
          onPick={(model) => {
            stt.save({ engine: STT_CLOUD_ENGINE, cloudModel: model });
            setOpen('listen');
          }}
        />
      )}
    </Section>
  );
}
