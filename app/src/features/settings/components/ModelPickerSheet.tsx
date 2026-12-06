import { useEffect, useMemo, useState } from 'react';
import { PROVIDER_NAMES, type ModelOption, type ProviderId } from '@/agent/providers';
import { Chip, ListItem, Mark, Row, Sheet, Stack, Tag, Text, TextField } from '@/ui';
import type { Providers } from '../useProviders';
import { filterModels, priceLabel } from './modelList';

export type Slot = 'model' | 'lightModel';

const MAX_SHOWN = 40;

const GROUP: Record<ProviderId, string> = {
  chatgpt: 'Incluso no plano · ChatGPT',
  openrouter: 'Por uso · OpenRouter',
  local: 'No seu servidor',
};

type Props = { slot: Slot; providers: Providers; onClose(): void };

/** Every connected provider's models in one list, searched together (ADR 0022). */
export function ModelPickerSheet({ slot, providers, onClose }: Props) {
  const { state, loadModels, pick } = providers;
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<ProviderId | null>(null);
  const current = slot === 'model' ? state.model : state.lightModel;

  useEffect(() => {
    if (!state.models) loadModels();
  }, [state.models, loadModels]);

  const groups = useMemo(() => filterModels(state.models ?? [], query, only, current, MAX_SHOWN), [state.models, query, only, current]);

  const choose = async (ref: string) => {
    await pick(slot, ref);
    onClose();
  };

  const row = (m: ModelOption) => (
    <ListItem
      key={m.ref}
      title={m.name}
      detail={m.name === m.id ? undefined : m.id}
      detailLines={1}
      leading={m.ref === current ? <Mark state="done" /> : undefined}
      trailing={m.provider === 'chatgpt' ? <Tag label="plano" tone="strong" /> : priceLabel(m) ? <Text variant="caption" color="muted">{priceLabel(m)}</Text> : undefined}
      onPress={() => choose(m.ref)}
      accessibilityLabel={`${m.name}, ${PROVIDER_NAMES[m.provider]}`}
    />
  );

  return (
    <Sheet title={slot === 'model' ? 'Modelo da conversa' : 'Modelo leve'} onClose={onClose}>
      <TextField accessibilityLabel="Buscar modelo" placeholder="Buscar em todos os provedores" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} />
      {(state.models?.length ?? 0) > 1 && (
        <Row wrap gap="xs">
          <Chip label="Todos" selected={only === null} onPress={() => setOnly(null)} />
          {state.models!.map((g) => (
            <Chip key={g.provider} label={PROVIDER_NAMES[g.provider]} selected={only === g.provider} onPress={() => setOnly(g.provider)} />
          ))}
        </Row>
      )}
      {state.loadingModels && <Text variant="body">Buscando os modelos…</Text>}
      {!state.loadingModels && state.models?.length === 0 && <Text variant="body">Conecte um provedor primeiro.</Text>}
      {slot === 'lightModel' && <ListItem title="Nenhum" detail="O título vem das primeiras palavras, sem rede" onPress={() => choose('')} />}
      {groups.map((g) => (
        <Stack key={g.provider} gap="xs">
          <Text variant="label" color="muted">
            {GROUP[g.provider]}
          </Text>
          {g.status === 'failed' && (
            <Text variant="body" color="danger">
              Não deu para listar: {g.message}
            </Text>
          )}
          {g.models.map(row)}
          {g.hidden > 0 && (
            <Text variant="caption" color="muted">
              Mais {g.hidden}. Busque pelo nome.
            </Text>
          )}
        </Stack>
      ))}
      <Text variant="caption" color="muted">
        Preço por milhão de tokens (entrada / saída). Se o plano do ChatGPT bater o limite, o Edji avisa e não troca de provedor sozinho.
      </Text>
    </Sheet>
  );
}
