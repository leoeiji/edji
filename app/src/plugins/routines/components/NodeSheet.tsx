import { useState } from 'react';
import { View } from 'react-native';
import { askEdji } from '@/core/events';
import { familyLook, radius, useTheme } from '@/theme';
import { Button, Icon, Sheet, Stack, Text, TextField } from '@/ui';
import { describeNode, type DescribeContext } from '../describe';
import { FAMILY_NAMES, familyOf, nodeTitle } from '../graph/family';
import { replaceNode } from '../graph/flow';
import { nodeIcon } from '../graph/look';
import type { Graph, GraphNode, Routine } from '../types';
import { saveGraph } from './saveGraph';

/** The text a node keeps that the person can change here; everything else goes through the chat. */
const TEXT_FIELDS: Partial<Record<GraphNode['kind'], { key: string; label: string; number?: boolean }>> = {
  notify: { key: 'text', label: 'Texto do aviso' },
  speak: { key: 'text', label: 'O que falar' },
  format: { key: 'template', label: 'Texto' },
  ask_user: { key: 'question', label: 'Pergunta' },
  wait: { key: 'seconds', label: 'Segundos de espera', number: true },
  limit: { key: 'count', label: 'Quantos itens', number: true },
  once: { key: 'withinMin', label: 'Janela, em minutos', number: true },
};

/**
 * Settings of one node (Figma 5m.4): its family and name, what it does in a sentence, the field that can change
 * here and "Pedir ao Edji" for the rest. A condition has its own screen (5m.5). Saving goes through the native
 * validation.
 */
export function NodeSheet({ routine, graph, node, ctx, onClose, onSaved }: { routine: Routine; graph: Graph; node: GraphNode; ctx: DescribeContext; onClose(): void; onSaved(): void }) {
  const t = useTheme();
  const [draft, setDraft] = useState<GraphNode>(node);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const field = TEXT_FIELDS[node.kind];
  const changed = JSON.stringify(draft) !== JSON.stringify(node);
  const family = familyOf(node);
  const look = familyLook(t, family);

  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      await saveGraph(routine, replaceNode(graph, draft));
      onSaved();
      onClose();
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : 'Não consegui salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      onClose={onClose}
      title={nodeTitle(node)}
      footer={
        <Stack gap="sm">
          {problem && <Text color="danger">{problem}</Text>}
          {changed ? (
            <Button label="Salvar" onPress={save} loading={saving} />
          ) : (
            <Button
              label="Pedir ao Edji para mudar"
              role="secondary"
              onPress={() => {
                askEdji(`Na rotina “${routine.name}”, quero mudar o passo “${describeNode(node, ctx)}” (${node.id}).`);
                onClose();
              }}
              accessibilityHint="Pede ao Edji no chat"
            />
          )}
        </Stack>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 38, height: 38, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center', backgroundColor: look.tile }}>
          <Icon name={nodeIcon(node, family)} size={20} tint={look.ink} />
        </View>
        <Text variant="caption" color="muted">
          {FAMILY_NAMES[family]}
        </Text>
      </View>
      <Text>{describeNode(node, ctx)}</Text>
      {field ? (
        <TextField
          label={field.label}
          value={String((draft as unknown as Record<string, unknown>)[field.key] ?? '')}
          keyboardType={field.number ? 'numeric' : 'default'}
          multiline={!field.number}
          onChangeText={(text) => setDraft({ ...draft, [field.key]: field.number ? Number(text.replace(/\D/g, '')) || 0 : text } as GraphNode)}
        />
      ) : (
        <Text color="muted">Esse passo muda pelo chat: peça ao Edji o que quer diferente.</Text>
      )}
      {node.onError && (
        <Text variant="caption" color="muted">
          Se falhar, segue para “{node.onError}”.
        </Text>
      )}
    </Sheet>
  );
}
