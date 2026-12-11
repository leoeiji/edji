import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { formatWhen } from '@/core/when';
import { space, useTheme } from '@/theme';
import { BackLink, Dot, Row, Stack, Text, Touchable } from '@/ui';
import { runLabel } from '../format';
import { listGraphRuns, type GraphRunRecord } from '../store';
import type { Routine, RoutineRun } from '../types';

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
 * The runs of a routine (Figma 5m.6): when, how it ended and, for a graph, the way through it, node by node.
 * Never shows what a notification said.
 */
export function RunsView({ routine, runs, onBack }: { routine: Routine; runs: RoutineRun[]; onBack(): void }) {
  const t = useTheme();
  const [graphRuns, setGraphRuns] = useState<GraphRunRecord[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (!routine.graph) return;
    // Loaded when the screen opens: the database module needs the device and stays out of the views' imports.
    import('@/core/db')
      .then(({ getDb }) => getDb())
      .then((db) => listGraphRuns(db, routine.id))
      .then(setGraphRuns, () => setGraphRuns([]));
  }, [routine.graph, routine.id]);

  const names = new Map((routine.graph?.nodes ?? []).map((n) => [n.id, n.id]));
  return (
    <>
      <BackLink label={routine.name} onPress={onBack} />
      <Text variant="title">Execuções</Text>
      {routine.graph ? (
        graphRuns === null ? null : graphRuns.length === 0 ? (
          <Text color="muted">Nunca rodou.</Text>
        ) : (
          graphRuns.map((run) => {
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
        )
      ) : runs.length === 0 ? (
        <Text color="muted">Nunca rodou.</Text>
      ) : (
        runs.map((run) => {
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
        })
      )}
    </>
  );
}
