import { useState } from 'react';
import { View } from 'react-native';
import { askEdji } from '@/core/events';
import { familyDot, familyLook, radius, speakerCorners, useTheme } from '@/theme';
import { Button, Dot, Icon, Row, Segmented, Stack, Text, Touchable, useBackHandler } from '@/ui';
import { OPERATORS } from '../graph/conditions';
import { nodeTitle } from '../graph/family';
import { fieldsOf } from '../graph/flow';
import type { ConditionRow, Graph, GraphNode, Routine } from '../types';
import { ConditionRowCard } from './ConditionRowCard';
import { saveGraph } from './saveGraph';

type Node = Extract<GraphNode, { kind: 'condition' }>;

const MAX_ROWS = 5;

/**
 * The condition editor (Figma 5m.5), one screen for every case: rows of [field] [operator] [value], joined by E or OU,
 * "Adicionar condição", and where each exit leads. Saving goes through the native validation.
 */
export function ConditionScreen({ routine, graph, node, onClose, onSaved }: { routine: Routine; graph: Graph; node: Node; onClose(): void; onSaved(): void }) {
  const t = useTheme();
  useBackHandler(onClose);
  const [mode, setMode] = useState<'all' | 'any'>(node.mode);
  const [rows, setRows] = useState<ConditionRow[]>(node.rows);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fields = fieldsOf(graph, routine.trigger);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const set = (i: number, row: ConditionRow) => setRows(rows.map((r, j) => (j === i ? row : r)));
  const exit = (key: string) => {
    const target = byId.get(node.branches?.[key] ?? '');
    return target ? `→ ${nodeTitle(target)}` : '→ termina aqui';
  };

  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      await saveGraph(routine, { ...graph, nodes: graph.nodes.map((n) => (n.id === node.id ? ({ ...node, mode, rows } as GraphNode) : n)) });
      onSaved();
      onClose();
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : 'Não consegui salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack gap="md">
      <Row gap="md">
        <Touchable onPress={onClose} accessibilityLabel="Voltar" hitSlop={12}>
          <Icon name="left" size={24} />
        </Touchable>
        <Text variant="title" grow numberOfLines={1}>
          {nodeTitle(node)}
        </Text>
        <Row gap="xs" style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.chip, backgroundColor: familyLook(t, 'condição').tile }}>
          <Dot color={familyDot(t, 'condição')} size={8} />
          <Text variant="graphTag" color="muted">
            condição
          </Text>
        </Row>
      </Row>

      {rows.length > 1 && (
        <Segmented
          kind="choice"
          options={[
            { key: 'all', label: 'Todas (E)' },
            { key: 'any', label: 'Qualquer (OU)' },
          ]}
          value={mode}
          onChange={setMode}
        />
      )}

      <Stack gap="xs">
        {rows.map((row, i) => (
          <Stack key={i} gap="xs">
            {i > 0 && (
              <View style={{ alignSelf: 'center', backgroundColor: t.surface, paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.chip }}>
                <Text variant="graphTag">{mode === 'all' ? 'E' : 'OU'}</Text>
              </View>
            )}
            <ConditionRowCard row={row} fields={fields} onChange={(r) => set(i, r)} onRemove={rows.length > 1 ? () => setRows(rows.filter((_, j) => j !== i)) : undefined} />
          </Stack>
        ))}
      </Stack>

      {rows.length < MAX_ROWS && fields.length > 0 && (
        <Touchable
          onPress={() => setRows([...rows, { field: { ref: fields[0].ref }, type: fields[0].type, op: OPERATORS[fields[0].type][0].op, value: '' }])}
          accessibilityLabel="Adicionar condição"
          style={[{ height: 40, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.muted, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, speakerCorners('edji', 14, 3)]}
        >
          <Icon name="plus" size={14} />
          <Text variant="label">Adicionar condição</Text>
        </Touchable>
      )}

      <Row gap="sm" align="flex-start">
        <ExitCard label="Verdadeiro" color={familyDot(t, 'saída')} text={exit('true')} strong />
        <ExitCard label="Falso" color={t.muted} text={exit('false')} />
      </Row>

      {problem && <Text color="danger">{problem}</Text>}
      <Row gap="sm">
        <Button label="Cancelar" role="secondary" onPress={onClose} />
        <View style={{ flex: 1 }} />
        <Button label="Salvar nó" onPress={save} loading={saving} />
      </Row>
      <Text variant="caption" color="muted">
        Mudar para onde cada saída vai é pedido ao Edji.{' '}
        <Text variant="caption" color="muted" style={{ textDecorationLine: 'underline' }} onPress={() => askEdji(`Na rotina “${routine.name}”, quero mudar para onde vão as saídas de “${nodeTitle(node)}”.`)}>
          Pedir
        </Text>
      </Text>
    </Stack>
  );
}

function ExitCard({ label, color, text, strong }: { label: string; color: string; text: string; strong?: boolean }) {
  const t = useTheme();
  return (
    <View style={[{ flex: 1, backgroundColor: strong ? t.surface : t.bg, borderWidth: strong ? 0 : 1.5, borderColor: t.surface, paddingHorizontal: 12, paddingVertical: 10, gap: 4 }, speakerCorners('edji', 14, 3)]}>
      <Row gap="xs">
        <Dot color={color} size={8} />
        <Text variant="label">{label}</Text>
      </Row>
      <Text variant="caption" color="muted" numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}
