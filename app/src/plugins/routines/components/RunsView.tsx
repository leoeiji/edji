import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { askEdji } from '@/core/events';
import { formatWhen } from '@/core/when';
import { space, speakerCorners, useTheme } from '@/theme';
import { Button, Dot, Row, Stack, Text, Touchable } from '@/ui';
import { nodeTitle } from '../graph/family';
import { runLabel } from '../format';
import { fixMessage } from '../panel';
import { listGraphRuns, type GraphRunRecord } from '../store';
import type { Routine, RoutineFailure, RoutineRun } from '../types';

const OUTCOMES: Record<GraphRunRecord['outcome'], string> = {
  running: 'Rodando',
  waiting: 'Esperando',
  done: 'Feito',
  skipped: 'Ignorada',
  failed: 'Falhou',
  blocked: 'Bloqueada',
  retry: 'Tentando de novo',
};

/**
 * The "Execuções" tab (Figma 5m.6): the open failure as a card with "Reprocessar" and the runs, when and how each
 * ended. A graph run opens to the way through it, node by node. Never shows what a notification said.
 */
export function RunsPanel({ routine, runs, failure, onRetry }: { routine: Routine; runs: RoutineRun[]; failure?: RoutineFailure; onRetry(): void }) {
  const t = useTheme();
  const [graphRuns, setGraphRuns] = useState<GraphRunRecord[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (!routine.graph) return;
    // Loaded when the tab opens: the database module needs the device and stays out of the views' imports.
    import('@/core/db')
      .then(({ getDb }) => getDb())
      .then((db) => listGraphRuns(db, routine.id))
      .then(setGraphRuns, () => setGraphRuns([]));
  }, [routine.graph, routine.id]);

  const names = new Map((routine.graph?.nodes ?? []).map((n) => [n.id, nodeTitle(n)]));
  const empty = routine.graph ? graphRuns?.length === 0 : runs.length === 0;
  return (
    <Stack gap="md">
      {failure && (
        <View style={[{ borderWidth: 1.5, borderColor: t.danger, backgroundColor: t.surface, padding: space.md, gap: space.sm }, speakerCorners('edji', 14, 3)]}>
          <Row gap="sm">
            <Dot color={t.danger} size={8} />
            <Text variant="label" color="danger" grow numberOfLines={2}>
              {failure.reason}
            </Text>
          </Row>
          <Text variant="caption" color="muted">
            Em {failure.where}, {formatWhen(failure.failedAt).toLowerCase()}. Reprocessar roda de novo com a mesma entrada.
          </Text>
          <Row gap="sm">
            <Button label="Reprocessar" size="sm" onPress={onRetry} accessibilityHint="Pede ao Edji no chat" />
            <Button label="Consertar" role="secondary" size="sm" onPress={() => askEdji(fixMessage(routine.name, failure))} accessibilityHint="Pede ao Edji no chat" />
          </Row>
        </View>
      )}
      {empty && <Text color="muted">Nunca rodou.</Text>}
      {routine.graph
        ? (graphRuns ?? []).map((run) => {
            const ok = run.outcome === 'done' || run.outcome === 'skipped' || run.outcome === 'waiting';
            return (
              <Stack key={run.queueId} gap="sm">
                <Touchable onPress={() => setOpen(open === run.queueId ? null : run.queueId)} accessibilityLabel={`${OUTCOMES[run.outcome]}, ${formatWhen(run.firedAt)}`}>
                  <Row gap="sm">
                    <Dot color={ok ? t.accent : t.danger} size={8} />
                    <Text grow numberOfLines={1} color={ok ? 'text' : 'danger'}>
                      {OUTCOMES[run.outcome]}
                      {run.detail && run.outcome !== 'done' ? ` · ${run.detail}` : ''}
                    </Text>
                    <Text variant="caption" color="muted" tabular>
                      {formatWhen(run.firedAt)}
                    </Text>
                  </Row>
                </Touchable>
                {open === run.queueId && (
                  <View style={{ marginLeft: space.lg, gap: space.xs }}>
                    {run.trace.map((n, i) => (
                      <Text key={i} variant="caption" color={n.outcome === 'failed' || n.outcome === 'blocked' ? 'danger' : 'muted'}>
                        {names.get(n.id) ?? n.id} · {n.outcome === 'done' ? 'ok' : n.outcome === 'waiting' ? 'esperou' : n.outcome === 'skipped' ? 'ignorou' : n.outcome === 'failed' ? 'falhou' : 'bloqueou'}
                        {n.detail ? ` · ${n.detail}` : ''}
                      </Text>
                    ))}
                  </View>
                )}
              </Stack>
            );
          })
        : runs.map((run) => {
            const ok = run.outcome === 'done';
            return (
              <Row key={run.id} gap="sm">
                <Dot color={ok ? t.accent : t.danger} size={8} />
                <Text color={ok ? 'text' : 'danger'} grow numberOfLines={1}>
                  {runLabel(run)}
                </Text>
                <Text variant="caption" color="muted" tabular>
                  {formatWhen(run.firedAt)}
                </Text>
              </Row>
            );
          })}
    </Stack>
  );
}
