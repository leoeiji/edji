import { Row, Speech, Stack, Text, Toggle } from '@/ui';

type Props = { facts: number; events: number; learning: boolean; onLearningChange(on: boolean): void };

/** The Edji telling what it remembers, with the switch for learning from conversations. */
export function MemoryHero({ facts, events, learning, onLearningChange }: Props) {
  return (
    <Speech
      mood={learning ? 'idle' : 'asleep'}
      top={
        <Text variant="caption" color="onSpeech">
          O que o Edji lembra
        </Text>
      }
    >
      <Text variant="title" color="onSpeech">
        {facts} {facts === 1 ? 'fato' : 'fatos'} · {events} {events === 1 ? 'acontecimento' : 'acontecimentos'}
      </Text>
      <Row gap="lg">
        <Stack gap="xs" grow>
          <Text variant="label" color="onSpeech">
            Aprender com as conversas
          </Text>
          <Text variant="caption" color="onSpeech">
            O modelo leve lê cada conversa guardada e anota o que vale lembrar. Sessões de voz não guardadas ficam de fora.
          </Text>
        </Stack>
        <Toggle onSpeech value={learning} onChange={onLearningChange} label="Aprender com as conversas" />
      </Row>
    </Speech>
  );
}
