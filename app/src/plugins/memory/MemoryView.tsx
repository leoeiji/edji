import { useState } from 'react';
import type { PluginContext } from '@/core/plugin';
import { Card, Confirm, Screen, Segmented, Text, TextField } from '@/ui';
import { MemoryDetail } from './components/MemoryDetail';
import { MemoryHero } from './components/MemoryHero';
import { MemoryRow } from './components/MemoryRow';
import { deleteAllMemories } from './store';
import type { MemoryKind } from './types';
import { useMemory } from './useMemory';

const TABS: { key: MemoryKind; label: string }[] = [
  { key: 'fact', label: 'Sobre você' },
  { key: 'event', label: 'Acontecimentos' },
];

/**
 * What the agent remembers (ADR 0012): facts and events, newest first, a
 * search on the device, the switch for learning from conversations, and a
 * sheet to edit or forget each one.
 */
export function MemoryView({ ctx }: { ctx: PluginContext }) {
  const m = useMemory(ctx);
  const [open, setOpen] = useState<number | null>(null);
  const { data } = m;
  if (!data) return null;

  const empty = m.query.trim()
    ? 'Nada encontrado.'
    : m.tab === 'fact'
      ? 'Nenhum fato ainda. Conte algo sobre você no chat, ou peça "anota que...".'
      : 'Nenhum acontecimento ainda. O que você contar que aconteceu aparece aqui.';

  return (
    <Screen>
      <MemoryHero facts={data.counts.fact} events={data.counts.event} learning={data.learning} onLearningChange={m.setLearning} />
      <TextField value={m.query} onChangeText={m.setQuery} placeholder="Buscar nas memórias" accessibilityLabel="Buscar nas memórias" />
      <Segmented options={TABS} value={m.tab} onChange={m.setTab} />

      {m.tab === 'fact' && !m.query.trim() && data.items.length > 0 && (
        <Text variant="caption" color="muted">
          Mais recentes primeiro. Se dois fatos se contradizem, o Edji usa o mais novo.
        </Text>
      )}

      {data.items.length === 0 ? (
        <Text color="muted">{empty}</Text>
      ) : (
        <Card>
          {data.items.map((item) => (
            <MemoryRow key={item.id} memory={item} onPress={() => setOpen(item.id)} />
          ))}
        </Card>
      )}

      {data.counts.fact + data.counts.event > 0 && (
        <Confirm
          label="Esquecer tudo"
          question="Esquecer tudo? Apaga todos os fatos e acontecimentos. As conversas ficam. Não dá para desfazer."
          onConfirm={async () => {
            await deleteAllMemories(ctx.db);
            ctx.notifyChanged();
          }}
        />
      )}

      {open !== null && <MemoryDetail ctx={ctx} id={open} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
