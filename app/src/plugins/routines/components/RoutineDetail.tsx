import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { askEdji } from '@/core/events';
import { missingPermissions, permissionById } from '@/core/permissions';
import { formatWhen } from '@/core/when';
import { radius, space, useTheme } from '@/theme';
import { BackLink, Button, Confirm, Dot, Icon, IconTile, Row, Section, Stack, Text, type IconName } from '@/ui';
import { describeAction, describeStep, describeTrigger } from '../describe';
import { runLabel } from '../format';
import { deleteMessage, fixMessage, routineIcon, runsThisMonth, statusLine, testMessage, toggleMessage } from '../panel';
import { placeNameIn } from '../places';
import { requiredPermissions } from '../requirements';
import type { GraphNode, Routine } from '../types';
import type { RoutinesData } from '../useRoutines';
import { GraphView } from './GraphView';
import { NodeSheet } from './NodeSheet';
import { RunsView } from './RunsView';

const MAX_SHOWN = 10;

/**
 * A routine (ADR 0029, Figma 5h · B2): the open failure on top with
 * "Consertar", then Quando / Se / Faça / Precisa / Criada, and the last runs.
 * Only the agent changes routines (ADR 0005), so every button sends a request
 * to the chat instead of changing anything here. A system routine (ADR 0030)
 * is the exception: it only turns on and off, right here, and has no Apagar.
 */
export function RoutineDetail({ routine: r, data, onBack, onChanged }: { routine: Routine; data: RoutinesData; onBack(): void; onChanged(): void }) {
  const t = useTheme();
  const ctx = { placeName: placeNameIn(data) };
  const required = requiredPermissions(r);
  const missing = missingPermissions(required, data.statuses);
  const runs = data.runs.filter((run) => run.routineId === r.id).slice(0, MAX_SHOWN);
  const failure = data.failures.find((f) => f.routineId === r.id);
  const failures = data.failures.filter((f) => f.routineId === r.id).length;
  const system = r.createdBy === 'edji';
  const who = system ? 'Rotina do sistema' : r.createdBy === 'agent' ? 'Pelo Edji' : 'Por você';
  const [node, setNode] = useState<GraphNode | null>(null);
  const [showRuns, setShowRuns] = useState(false);
  if (showRuns) return <RunsView routine={r} runs={runs} onBack={() => setShowRuns(false)} />;
  return (
    <>
      <BackLink label="Rotinas" onPress={onBack} />
      <Row gap="md">
        <IconTile name={routineIcon(r)} size={44} />
        <Stack gap="xs" grow>
          <Text variant="title">{r.name}</Text>
          <Row gap="sm">
            <Dot color={r.enabled ? t.accent : t.muted} size={8} hollow={!r.enabled} />
            <Text variant="caption" color="muted">
              {statusLine(r.enabled, runsThisMonth(data.runs, r.id))}
            </Text>
          </Row>
        </Stack>
      </Row>

      {failure && (
        <View style={[styles.alert, { borderColor: t.danger }]}>
          <Dot color={t.danger} size={8} />
          <Text color="danger" grow numberOfLines={2}>
            {failure.reason}, {formatWhen(failure.failedAt).toLowerCase()}
            {failures > 1 ? ` (+${failures - 1})` : ''}
          </Text>
          <Button label="Consertar" role="text" size="sm" onPress={() => askEdji(fixMessage(r.name, failure))} accessibilityHint="Pede ao Edji no chat" />
        </View>
      )}

      {r.graph && (
        <Section title="Como funciona">
          <GraphView graph={r.graph} trigger={r.trigger} ctx={ctx} onOpen={setNode} />
        </Section>
      )}
      {node && <NodeSheet routine={r} node={node} ctx={ctx} onClose={() => setNode(null)} onSaved={onChanged} />}

      <Section title={r.graph ? 'Detalhes' : 'Como funciona'}>
        {!r.graph && (
          <Line label="Quando" icon={routineIcon(r)}>
            <Text variant="label">{describeTrigger(r.trigger, ctx)}</Text>
          </Line>
        )}
        {!r.graph && r.steps.length > 0 && (
          <Line label="Se" icon="drag">
            {r.steps.map((s) => (
              <Text key={s.id}>{capitalize(describeStep(s, ctx))}</Text>
            ))}
          </Line>
        )}
        {!r.graph && (
          <Line label="Faça" icon="note">
            {r.actions.map((a, i) => (
              <Text key={i} variant={i === 0 ? 'label' : 'body'}>
                {capitalize(describeAction(a))}
              </Text>
            ))}
          </Line>
        )}
        {required.length > 0 && (
          <Line label="Precisa" icon={missing.length ? 'close' : 'check'}>
            {required.map((id) => {
              const ok = !missing.includes(id);
              return (
                <Text key={id} variant="label" color={ok ? 'text' : 'danger'}>
                  {permissionById(id).label}
                  {ok ? '' : ' · falta'}
                </Text>
              );
            })}
          </Line>
        )}
        <Line label="Criada" icon={r.createdBy === 'edji' ? 'sun' : 'wave'}>
          <Text variant="label">
            {who}, {formatWhen(r.createdAt).toLowerCase()}
          </Text>
        </Line>
      </Section>

      <Section title="Atividade">
        {runs.length === 0 ? (
          <Text color="muted">Nunca rodou.</Text>
        ) : (
          runs.slice(0, r.graph ? 3 : MAX_SHOWN).map((run) => {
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
      </Section>

      <Row gap="sm" wrap>
        <Button label="Execuções" role="secondary" size="sm" onPress={() => setShowRuns(true)} />
        <Button label="Testar" role="secondary" size="sm" onPress={() => askEdji(testMessage(r.name))} accessibilityHint="Pede ao Edji no chat" />
        <Button
          label={r.enabled ? 'Pausar' : 'Ativar'}
          role="secondary"
          size="sm"
          onPress={() => (system ? EdjiAssistant?.setRoutineEnabled(r.id, !r.enabled).then(onChanged, onChanged) : askEdji(toggleMessage(r.name, r.enabled)))}
          accessibilityHint={system ? undefined : 'Pede ao Edji no chat'}
        />
      </Row>
      {!system && (
        <Confirm
          label="Apagar"
          size="sm"
          question={`Pedir ao Edji para apagar “${r.name}”?`}
          confirm="Pedir"
          onConfirm={() => askEdji(deleteMessage(r.name))}
        />
      )}
      <Text variant="caption" color="muted">
        {system ? 'Rotina do sistema: vem com o app e só liga e desliga.' : 'Os botões mandam o pedido ao Edji no chat. Só ele muda as rotinas.'}
      </Text>
    </>
  );
}

/** One line of "Como funciona": the name on the left, an icon and what it says on the right. */
function Line({ label, icon, children }: { label: string; icon: IconName; children: ReactNode }) {
  return (
    <Row gap="md" align="flex-start" style={styles.line}>
      <Text variant="caption" color="muted" style={styles.label}>
        {label}
      </Text>
      <Icon name={icon} size={18} color="muted" />
      <Stack gap="xs" grow>
        {children}
      </Stack>
    </Row>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const styles = StyleSheet.create({
  alert: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.corner, paddingLeft: space.md },
  line: { paddingVertical: space.xs },
  label: { width: 64 },
});
