import { useState } from 'react';
import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { askEdji } from '@/core/events';
import { Button, Sheet, Stack, Text, TextField } from '@/ui';
import { describeNode, type DescribeContext } from '../describe';
import { fieldsOf, replaceNode } from '../graph/flow';
import type { Graph, GraphNode, Routine } from '../types';
import { ConditionEditor } from './ConditionEditor';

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
 * The settings of one node (Figma 5m.4): what it does in a sentence, the field that can change here (a condition has
 * its own editor, Figma 5m.5) and "Pedir ao Edji" for the rest. Saving goes through the native validation.
 */
export function NodeSheet({ routine, node, ctx, onClose, onSaved }: { routine: Routine; node: GraphNode; ctx: DescribeContext; onClose(): void; onSaved(): void }) {
  const graph = routine.graph as Graph;
  const [draft, setDraft] = useState<GraphNode>(node);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const field = TEXT_FIELDS[node.kind];
  const changed = JSON.stringify(draft) !== JSON.stringify(node);

  const save = async () => {
    if (!EdjiAssistant) return;
    setSaving(true);
    setProblem(null);
    try {
      const next = replaceNode(graph, draft);
      await EdjiAssistant.updateRoutine(routine.id, { name: routine.name, trigger: routine.trigger, steps: [], actions: [], examples: [], graph: next });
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
      title={capitalize(describeNode(node, ctx))}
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
      {draft.kind === 'condition' ? (
        <ConditionEditor
          mode={draft.mode}
          rows={draft.rows}
          fields={fieldsOf(graph, routine.trigger)}
          onChange={({ mode, rows }) => setDraft({ ...draft, mode, rows })}
        />
      ) : field ? (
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

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
