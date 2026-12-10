import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { askEdji } from '@/core/events';
import { missingPermissions, permissionById } from '@/core/permissions';
import { formatWhen } from '@/core/when';
import { useTheme } from '@/theme';
import { BackLink, Button, Confirm, Dot, IconButton, Row, Segmented, Stack, Text } from '@/ui';
import { dryEnv } from '../graph/dry';
import { graphOf } from '../graph/convert';
import { dryRun, type DryPath } from '../graph/run';
import { deleteMessage, retryMessage, runsThisMonth, statusLine, toggleMessage } from '../panel';
import { placeNameIn } from '../places';
import { requiredPermissions } from '../requirements';
import type { GraphNode, Routine } from '../types';
import type { RoutinesData } from '../useRoutines';
import { ConditionScreen } from './ConditionScreen';
import { GraphCanvas } from './GraphCanvas';
import type { NodeState } from './NodeCard';
import { NodeSheet } from './NodeSheet';
import { RunsPanel } from './RunsView';

type Tab = 'grafo' | 'execucoes';
const TABS: { key: Tab; label: string }[] = [
  { key: 'grafo', label: 'Grafo' },
  { key: 'execucoes', label: 'Execuções' },
];

const MAX_SHOWN = 20;

/**
 * A routine as a graph (ADR 0044, Figma 5m.3 and 5m.6): header with the test button, "Grafo" and "Execuções" tabs.
 * Every routine opens here: one that is still a chain is read as a graph just to be drawn. A node opens its sheet,
 * a condition its own screen. Play runs the graph without effects (dry run) and lights the path it took.
 */
export function RoutineScreen({ routine: r, data, initialTest, onBack, onChanged }: { routine: Routine; data: RoutinesData; initialTest?: boolean; onBack(): void; onChanged(): void }) {
  const t = useTheme();
  const ctx = { placeName: placeNameIn(data) };
  const graph = useMemo(() => graphOf(r), [r]);
  const failure = data.failures.find((f) => f.routineId === r.id);
  const runs = data.runs.filter((run) => run.routineId === r.id).slice(0, MAX_SHOWN);
  const required = requiredPermissions(r);
  const missing = missingPermissions(required, data.statuses);
  const system = r.createdBy === 'edji';
  const [tab, setTab] = useState<Tab>('grafo');
  const [node, setNode] = useState<GraphNode | null>(null);
  const [testing, setTesting] = useState(false);
  const [path, setPath] = useState<DryPath | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const test = async () => {
    if (!EdjiAssistant) return setProblem('Só funciona no app Android do Edji.');
    const b = EdjiAssistant;
    setTesting(true);
    setProblem(null);
    setPath(null);
    try {
      const paths = await dryRun(graph, failure?.input ?? {}, dryEnv((step, values, dry) => b.runGraphStep(step, values, dry)), 1);
      setPath(paths[0] ?? null);
      setTab('grafo');
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : 'Não consegui testar.');
    } finally {
      setTesting(false);
    }
  };
  // "Testar" from the chat card opens the screen already running.
  useEffect(() => {
    if (initialTest) test();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const states: Record<string, NodeState> = {};
  if (path) {
    for (const n of path.trace) states[n.id] = n.outcome === 'failed' || n.outcome === 'blocked' ? 'falha' : n.outcome === 'skipped' ? 'pulado' : 'aceso';
    states.trigger = 'aceso';
  }

  if (node?.kind === 'condition') return <ConditionScreen routine={r} graph={graph} node={node} onClose={() => setNode(null)} onSaved={onChanged} />;

  return (
    <>
      <BackLink label="Rotinas" onPress={onBack} />
      <Row gap="md">
        <Stack gap="xs" grow>
          <Text variant="title" numberOfLines={2}>
            {r.name}
          </Text>
          <Row gap="sm">
            <Dot color={r.enabled ? t.accent : t.muted} size={8} hollow={!r.enabled} />
            <Text variant="caption" color="muted">
              {statusLine(r.enabled, runsThisMonth(data.runs, r.id))} · {graph.nodes.length} {graph.nodes.length === 1 ? 'nó' : 'nós'}
            </Text>
          </Row>
        </Stack>
        <IconButton icon="play" label="Testar rotina" role="primary" onPress={test} disabled={testing} />
      </Row>

      <Segmented options={TABS} value={tab} onChange={setTab} />

      {tab === 'grafo' ? (
        <>
          <GraphCanvas graph={graph} trigger={r.trigger} ctx={ctx} states={states} selectedId={node?.id} onOpen={setNode} />
          {path && (
            <Text variant="caption" color={path.status === 'failed' || path.status === 'blocked' ? 'danger' : 'muted'}>
              Teste sem efeitos: {path.status === 'done' ? 'passou por ' + path.trace.length + ' passos' : path.status === 'skipped' ? 'terminou sem agir' : path.detail || 'não terminou'}.
            </Text>
          )}
          {problem && <Text color="danger">{problem}</Text>}
          {required.length > 0 && (
            <Text variant="caption" color={missing.length ? 'danger' : 'muted'}>
              Precisa de {required.map((id) => permissionById(id).label + (missing.includes(id) ? ' (falta)' : '')).join(', ')}.
            </Text>
          )}
          <Text variant="caption" color="muted">
            Criada {r.createdBy === 'edji' ? 'pelo sistema' : r.createdBy === 'agent' ? 'pelo Edji' : 'por você'}, {formatWhen(r.createdAt).toLowerCase()}. Toque num nó para ver ou ajustar.
          </Text>
        </>
      ) : (
        <RunsPanel routine={r} runs={runs} failure={failure} onRetry={() => askEdji(retryMessage(r.name))} />
      )}

      <Row gap="sm" wrap>
        <Button
          label={r.enabled ? 'Pausar' : 'Ativar'}
          role="secondary"
          size="sm"
          onPress={() => (system ? EdjiAssistant?.setRoutineEnabled(r.id, !r.enabled).then(onChanged, onChanged) : askEdji(toggleMessage(r.name, r.enabled)))}
          accessibilityHint={system ? undefined : 'Pede ao Edji no chat'}
        />
        {!system && <Confirm label="Apagar" size="sm" question={`Pedir ao Edji para apagar “${r.name}”?`} confirm="Pedir" onConfirm={() => askEdji(deleteMessage(r.name))} />}
      </Row>
      <View />
      {node && <NodeSheet routine={r} graph={graph} node={node} ctx={ctx} onClose={() => setNode(null)} onSaved={onChanged} />}
    </>
  );
}
