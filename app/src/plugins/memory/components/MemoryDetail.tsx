import { useEffect, useState } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getConversation } from '@/core/chatStore';
import type { PluginContext } from '@/core/plugin';
import { useTheme } from '@/theme';
import { memoryDay, notedAt, sourceLabel } from '../format';
import { similarTo } from '../search';
import { deleteMemory, getMemory, updateMemoryText } from '../store';
import { MAX_MEMORY_TEXT, cleanText, type Memory } from '../types';

type Props = { ctx: PluginContext; id: number; onClose(): void };

/**
 * One memory in a sheet: edit the text, see when and where it came from,
 * the similar ones (from stored vectors, no network) to delete an outdated
 * one, and forget it. Nothing is replaced by itself (ADR 0012).
 */
export function MemoryDetail({ ctx, id, onClose }: Props) {
  const t = useTheme();
  const [memory, setMemory] = useState<Memory | null>(null);
  const [text, setText] = useState('');
  const [similar, setSimilar] = useState<Memory[]>([]);
  const [conversation, setConversation] = useState<{ id: number; title: string } | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const m = await getMemory(ctx.db, id);
      if (!live) return;
      setMemory(m);
      setText(m?.text ?? '');
      if (!m) return;
      const [near, conv] = await Promise.all([similarTo(ctx.db, id), m.conversationId ? getConversation(ctx.db, m.conversationId) : null]);
      if (!live) return;
      setSimilar(near);
      setConversation(conv ? { id: conv.id, title: conv.title } : null);
    })();
    return () => {
      live = false;
    };
  }, [ctx.db, id]);

  const save = async () => {
    const clean = cleanText(text);
    if (!memory || !clean || clean === memory.text) return onClose();
    await updateMemoryText(ctx.db, memory.id, clean.slice(0, MAX_MEMORY_TEXT), Date.now());
    ctx.notifyChanged();
    onClose();
  };

  const forget = () =>
    Alert.alert('Esquecer?', 'O Edji deixa de lembrar disso. Não dá para desfazer.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Esquecer',
        style: 'destructive',
        onPress: async () => {
          await deleteMemory(ctx.db, id);
          ctx.notifyChanged();
          onClose();
        },
      },
    ]);

  const forgetSimilar = async (other: Memory) => {
    await deleteMemory(ctx.db, other.id);
    setSimilar((list) => list.filter((m) => m.id !== other.id));
    ctx.notifyChanged();
  };

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.scrim, { backgroundColor: t.scrim }]} onPress={onClose} accessibilityLabel="Fechar" />
      <View style={[styles.sheet, { backgroundColor: t.bg }]}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={[styles.title, { color: t.text }]}>{memory?.kind === 'event' ? 'Acontecimento' : 'Fato'}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            maxLength={MAX_MEMORY_TEXT}
            accessibilityLabel="O que o Edji lembra"
            style={[styles.input, { color: t.text, borderColor: t.line, backgroundColor: t.surface }]}
          />
          {memory && (
            <View style={[styles.box, { backgroundColor: t.toolBg, borderColor: t.line }]}>
              {memory.kind === 'event' && <Info label="Quando" value={memoryDay(memory)} />}
              {memory.people.length > 0 && <Info label="Com" value={memory.people.join(', ')} />}
              {memory.place && <Info label="Onde" value={memory.place} />}
              <Info label="Anotado em" value={notedAt(memory.createdAt)} />
              <Info label="Como" value={sourceLabel(memory)} />
              {conversation && (
                <Pressable onPress={() => Linking.openURL(`edji://chat/${conversation.id}`)} accessibilityRole="link" style={styles.info}>
                  <Text style={[styles.infoLabel, { color: t.muted }]}>De onde</Text>
                  <Text style={[styles.link, { color: t.accent }]} numberOfLines={1}>
                    {conversation.title} ›
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          {similar.length > 0 && (
            <View style={styles.similar}>
              <Text style={[styles.eyebrow, { color: t.muted }]}>PARECIDAS</Text>
              <Text style={[styles.note, { color: t.muted }]}>Nada é substituído sozinho: vale a mais nova. Apague a antiga se não servir mais.</Text>
              {similar.map((m) => (
                <View key={m.id} style={[styles.similarRow, { backgroundColor: t.toolBg, borderColor: t.line }]}>
                  <View style={styles.similarText}>
                    <Text style={[styles.text, { color: t.text }]}>{m.text}</Text>
                    <Text style={[styles.note, { color: t.muted }]}>{memoryDay(m)}</Text>
                  </View>
                  <Pressable onPress={() => forgetSimilar(m)} accessibilityRole="button" accessibilityLabel={`Apagar ${m.text}`} style={styles.iconButton}>
                    <Text style={[styles.danger, { color: t.danger }]}>Apagar</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
        <View style={styles.actions}>
          <Pressable onPress={forget} accessibilityRole="button" style={[styles.button, { borderColor: t.line, borderWidth: 1 }]}>
            <Text style={[styles.buttonText, { color: t.danger }]}>Esquecer</Text>
          </Pressable>
          <Pressable onPress={save} accessibilityRole="button" style={[styles.button, { backgroundColor: t.accent }]}>
            <Text style={[styles.buttonText, { color: t.onAccent }]}>Salvar</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={styles.info}>
      <Text style={[styles.infoLabel, { color: t.muted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: t.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1 },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%', paddingBottom: 24 },
  body: { padding: 20, gap: 14 },
  title: { fontSize: 20, fontWeight: '900' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, lineHeight: 24, minHeight: 80, textAlignVertical: 'top' },
  box: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 4 },
  info: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 44 },
  infoLabel: { fontSize: 14 },
  infoValue: { fontSize: 14, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
  link: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  similar: { gap: 8 },
  eyebrow: { fontSize: 13, fontWeight: '700', letterSpacing: 0.6 },
  note: { fontSize: 12, lineHeight: 17 },
  similarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingLeft: 14 },
  similarText: { flex: 1, paddingVertical: 10, gap: 3 },
  text: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  iconButton: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  danger: { fontSize: 14, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },
  button: { flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '700' },
});
