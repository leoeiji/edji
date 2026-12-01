import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { getConversation } from '@/core/chatStore';
import type { PluginContext } from '@/core/plugin';
import { Actions, Button, Card, Confirm, KeyValue, Section, Sheet, Text, TextField } from '@/ui';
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

  const forget = async () => {
    await deleteMemory(ctx.db, id);
    ctx.notifyChanged();
    onClose();
  };

  const forgetSimilar = async (other: Memory) => {
    await deleteMemory(ctx.db, other.id);
    setSimilar((list) => list.filter((m) => m.id !== other.id));
    ctx.notifyChanged();
  };

  return (
    <Sheet
      title={memory?.kind === 'event' ? 'Acontecimento' : 'Fato'}
      onClose={onClose}
      footer={
        <Actions>
          <Button label="Salvar" onPress={save} />
        </Actions>
      }
    >
      <TextField multiline minHeight={84} maxHeight={200} value={text} onChangeText={setText} maxLength={MAX_MEMORY_TEXT} accessibilityLabel="O que o Edji lembra" />
      {memory && (
        <Card>
          {memory.kind === 'event' && <KeyValue label="Quando" value={memoryDay(memory)} />}
          {memory.people.length > 0 && <KeyValue label="Com" value={memory.people.join(', ')} />}
          {memory.place && <KeyValue label="Onde" value={memory.place} />}
          <KeyValue label="Anotado em" value={notedAt(memory.createdAt)} />
          <KeyValue label="Como" value={sourceLabel(memory)} />
          {conversation && (
            <>
              <KeyValue label="De onde" value={conversation.title} />
              <Actions>
                <Button role="text" size="sm" label="Abrir conversa" onPress={() => Linking.openURL(`edji://chat/${conversation.id}`)} />
              </Actions>
            </>
          )}
        </Card>
      )}
      {similar.length > 0 && (
        <Section title="Parecidas" lead="Nada é substituído sozinho: vale a mais nova. Apague a antiga se não servir mais." card={false}>
          {similar.map((m) => (
            <Card key={m.id} gap="sm">
              <Text>{m.text}</Text>
              <Text variant="caption" color="muted">
                {memoryDay(m)}
              </Text>
              <Actions>
                <Button role="danger" size="sm" label="Apagar" accessibilityLabel={`Apagar ${m.text}`} onPress={() => forgetSimilar(m)} />
              </Actions>
            </Card>
          ))}
        </Section>
      )}
      <Confirm label="Esquecer" question="Esquecer? O Edji deixa de lembrar disso. Não dá para desfazer." onConfirm={forget} />
    </Sheet>
  );
}
