import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { PluginContext } from '@/core/plugin';
import { useTheme } from '@/theme';
import { MemoryDetail } from './components/MemoryDetail';
import { MemoryHero } from './components/MemoryHero';
import { MemoryRow } from './components/MemoryRow';
import { deleteAllMemories } from './store';
import type { MemoryKind } from './types';
import { useMemory } from './useMemory';

const TABS: { kind: MemoryKind; label: string }[] = [
  { kind: 'fact', label: 'Sobre você' },
  { kind: 'event', label: 'Acontecimentos' },
];

/**
 * What the agent remembers (ADR 0012): facts and events, newest first, a
 * search on the device, the switch for learning from conversations, and a
 * sheet to edit or forget each one.
 */
export function MemoryView({ ctx }: { ctx: PluginContext }) {
  const t = useTheme();
  const m = useMemory(ctx);
  const [open, setOpen] = useState<number | null>(null);
  const { data } = m;
  if (!data) return null;

  const forgetAll = () =>
    Alert.alert('Esquecer tudo?', 'Apaga todos os fatos e acontecimentos. As conversas ficam. Não dá para desfazer.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Esquecer tudo',
        style: 'destructive',
        onPress: async () => {
          await deleteAllMemories(ctx.db);
          ctx.notifyChanged();
        },
      },
    ]);

  const empty = m.query.trim()
    ? 'Nada encontrado.'
    : m.tab === 'fact'
      ? 'Nenhum fato ainda. Conte algo sobre você no chat, ou peça "anota que...".'
      : 'Nenhum acontecimento ainda. O que você contar que aconteceu aparece aqui.';

  return (
    <ScrollView contentContainerStyle={styles.root} keyboardShouldPersistTaps="handled">
      <MemoryHero facts={data.counts.fact} events={data.counts.event} learning={data.learning} onLearningChange={m.setLearning} />

      <TextInput
        value={m.query}
        onChangeText={m.setQuery}
        placeholder="Buscar nas memórias"
        placeholderTextColor={t.muted}
        accessibilityLabel="Buscar nas memórias"
        style={[styles.search, { backgroundColor: t.surface, color: t.text }]}
      />

      <View style={[styles.tabs, { backgroundColor: t.surface }]} accessibilityRole="tablist">
        {TABS.map((tab) => {
          const active = tab.kind === m.tab;
          return (
            <Pressable
              key={tab.kind}
              onPress={() => m.setTab(tab.kind)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[styles.tab, active && { backgroundColor: t.bg }]}
            >
              <Text style={[styles.tabText, { color: active ? t.accent : t.muted, fontWeight: active ? '700' : '500' }]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {m.tab === 'fact' && !m.query.trim() && data.items.length > 0 && (
        <Text style={[styles.note, { color: t.muted }]}>Mais recentes primeiro. Se dois fatos se contradizem, o Edji usa o mais novo.</Text>
      )}

      {data.items.length === 0 ? (
        <Text style={[styles.empty, { color: t.muted }]}>{empty}</Text>
      ) : (
        <View style={[styles.list, { backgroundColor: t.toolBg, borderColor: t.line }]}>
          {data.items.map((item, i) => (
            <MemoryRow key={item.id} memory={item} first={i === 0} onPress={() => setOpen(item.id)} />
          ))}
        </View>
      )}

      {data.counts.fact + data.counts.event > 0 && (
        <Pressable onPress={forgetAll} accessibilityRole="button" style={styles.forgetAll}>
          <Text style={[styles.forgetAllText, { color: t.danger }]}>Esquecer tudo</Text>
        </Pressable>
      )}

      {open !== null && <MemoryDetail ctx={ctx} id={open} onClose={() => setOpen(null)} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { padding: 16, paddingBottom: 32, gap: 14 },
  search: { borderRadius: 14, paddingHorizontal: 14, height: 48, fontSize: 15 },
  tabs: { flexDirection: 'row', borderRadius: 14, padding: 4, gap: 4 },
  tab: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 14 },
  note: { fontSize: 12, lineHeight: 17 },
  empty: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingVertical: 24, paddingHorizontal: 12 },
  list: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  forgetAll: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  forgetAllText: { fontSize: 14, fontWeight: '700' },
});
