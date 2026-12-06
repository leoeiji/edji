import { useState } from 'react';
import { parseModelRef, PROVIDER_NAMES, readiness } from '@/agent/providers';
import { ListItem, Section, Text } from '@/ui';
import type { Providers } from '../useProviders';
import { ModelPickerSheet, type Slot } from './ModelPickerSheet';

/**
 * Which model does what (ADR 0022): the conversation, the light one for quick
 * tasks (titles, memory) and, fixed, the memory's embeddings on OpenRouter.
 * Each slot can come from any connected provider.
 */
export function ModelSettings({ providers }: { providers: Providers }) {
  const { state } = providers;
  const [slot, setSlot] = useState<Slot | null>(null);

  const describe = (ref: string | null, empty: string): { text: string; off: boolean } => {
    if (!ref) return { text: empty, off: false };
    const { provider, id } = parseModelRef(ref);
    const off = readiness(state.connections, ref) === 'providerOff';
    return { text: `${id} · ${PROVIDER_NAMES[provider]}${off ? ' (desconectado)' : ''}`, off };
  };
  const main = describe(state.model, 'Nenhum escolhido');
  const light = describe(state.lightModel, 'Nenhum: o título são as primeiras palavras');

  return (
    <Section title="Modelos">
      <ListItem title="Conversa" detail={main.text} detailColor={main.off ? 'danger' : 'muted'} onPress={() => setSlot('model')} />
      <ListItem title="Leve" detail={light.text} detailColor={light.off ? 'danger' : 'muted'} onPress={() => setSlot('lightModel')} />
      <ListItem
        title="Memória"
        detail={state.connections.openrouterKey ? 'Busca por sentido no OpenRouter' : 'Só busca por palavras (conecte o OpenRouter para buscar por sentido)'}
      />
      <Text variant="caption" color="muted">
        O leve faz tarefas rápidas fora da conversa: dar título e aprender com as conversas. Recebe só o primeiro pedido e a primeira
        resposta de cada conversa.
      </Text>
      {slot && <ModelPickerSheet slot={slot} providers={providers} onClose={() => setSlot(null)} />}
    </Section>
  );
}
