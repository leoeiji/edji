import { missingPermissions, permissionById } from '@/core/permissions';
import { formatWhen } from '@/core/when';
import { EdjiAssistant } from '../../../../modules/edji-assistant';
import { BackLink, Mark, Row, Section, Stack, SwitchItem, Text } from '@/ui';
import { describeAction, describeStep, describeTrigger } from '../describe';
import { runLabel } from '../format';
import { placeNameIn } from '../places';
import { requiredPermissions } from '../requirements';
import type { Routine } from '../types';
import type { RoutinesData } from '../useRoutines';
import { EnabledTag } from './RoutineList';

const MAX_SHOWN = 10;

type Props = { routine: Routine; data: RoutinesData; onBack(): void; onChanged(): void };

/**
 * A routine, read-only: trigger, steps, actions, permissions, open failures
 * and last runs. A system routine (ADR 0030) has a switch, its only change.
 */
export function RoutineDetail({ routine: r, data, onBack, onChanged }: Props) {
  const required = requiredPermissions(r);
  const missing = missingPermissions(required, data.statuses);
  const runs = data.runs.filter((run) => run.routineId === r.id).slice(0, MAX_SHOWN);
  const failures = data.failures.filter((f) => f.routineId === r.id);
  return (
    <>
      <BackLink label="Rotinas" onPress={onBack} />
      <Text variant="display">{r.name}</Text>
      <Row>
        <EnabledTag enabled={r.enabled} />
        <Text variant="caption" color="muted" grow>
          {r.createdBy === 'edji' ? 'Rotina do sistema, criada ' : `Criada ${r.createdBy === 'agent' ? 'pelo Edji ' : ''}`}em{' '}
          {formatWhen(r.createdAt).toLowerCase()}
        </Text>
      </Row>
      {r.createdBy === 'edji' && (
        <SwitchItem
          title="Ligada"
          value={r.enabled}
          onChange={(on) => {
            EdjiAssistant?.setRoutineEnabled(r.id, on).then(onChanged, onChanged);
          }}
        />
      )}

      <Section title="Quando">
        <Text>{describeTrigger(r.trigger, { placeName: placeNameIn(data) })}</Text>
      </Section>

      {r.steps.length > 0 && (
        <Section title="Etapas">
          {r.steps.map((s, i) => (
            <Text key={s.id}>
              {i + 1}. {capitalize(describeStep(s, { placeName: placeNameIn(data) }))}
            </Text>
          ))}
        </Section>
      )}

      <Section title="Então">
        {r.actions.map((a, i) => (
          <Text key={i}>
            {i + 1}. {capitalize(describeAction(a))}
          </Text>
        ))}
      </Section>

      {required.length > 0 && (
        <Section title="Permissões">
          {required.map((id) => {
            const ok = !missing.includes(id);
            return (
              <Row key={id}>
                <Mark state={ok ? 'done' : 'missing'} label={ok ? 'Permitida' : 'Falta'} />
                <Text color={ok ? 'text' : 'danger'} grow>
                  {permissionById(id).label}
                </Text>
              </Row>
            );
          })}
        </Section>
      )}

      {failures.length > 0 && (
        <Section title={`Falhas para corrigir (${failures.length})`}>
          {failures.slice(0, MAX_SHOWN).map((f) => (
            <Stack key={f.id} gap="xs">
              <Row>
                <Mark state="failed" />
                <Text variant="label">{formatWhen(f.failedAt)}</Text>
              </Row>
              <Text color="danger">{f.reason}</Text>
            </Stack>
          ))}
          <Text variant="caption" color="muted">
            A entrada de cada falha fica guardada no aparelho. Peça ao Edji: “por que a rotina {r.name} falhou?”. Ele corrige a rotina e
            reprocessa.
          </Text>
        </Section>
      )}

      <Section title="Últimas execuções">
        {runs.length === 0 ? (
          <Text color="muted">Nunca rodou.</Text>
        ) : (
          runs.map((run) => (
            <Row key={run.id} gap="md" align="flex-start">
              <Text>{formatWhen(run.firedAt)}</Text>
              <Text variant="label" color={run.outcome === 'done' ? 'text' : 'danger'} align="right" grow>
                {runLabel(run)}
              </Text>
            </Row>
          ))
        )}
      </Section>

      <Text variant="caption" color="muted">
        Só o Edji muda rotinas. Fale “desativa a rotina {r.name}” ou “apaga a rotina {r.name}”.
      </Text>
    </>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
