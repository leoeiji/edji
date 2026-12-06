import { missingPermissions } from '@/core/permissions';
import { Button, Card, Row, Speech, Tag, Text } from '@/ui';
import { describeRoutine } from '../describe';
import { routineFooter } from '../format';
import { placeNameIn } from '../places';
import { requiredPermissions } from '../requirements';
import type { RoutinesData } from '../useRoutines';

const HOW_TO =
  'Para criar, mudar, ativar ou desativar uma rotina, segure o botão lateral e fale com o Edji. Ex.: “quando eu entrar no carro, abre o Spotify”. Ou comece de uma rotina pronta.';

/** Every routine with its state, and how to ask for one. */
export function RoutineList({ data, onOpen, onReady }: { data: RoutinesData; onOpen(id: string): void; onReady(): void }) {
  const readyButton = <Button label="Ver rotinas prontas" role="secondary" full onPress={onReady} />;
  if (data.routines.length === 0) {
    return (
      <>
        <Speech>
          <Text variant="speech" color="onSpeech">
            Nenhuma rotina ainda.
          </Text>
          <Text color="onSpeech">{HOW_TO}</Text>
        </Speech>
        {readyButton}
      </>
    );
  }
  return (
    <>
      {data.routines.map((r) => {
        const missing = missingPermissions(requiredPermissions(r), data.statuses);
        const failures = data.failures.filter((f) => f.routineId === r.id).length;
        const alert = missing.length > 0 || failures > 0;
        return (
          <Card key={r.id} gap="sm" onPress={() => onOpen(r.id)}>
            <Text variant="label">{r.name}</Text>
            <Text variant="caption" color="muted">
              {describeRoutine(r, { placeName: placeNameIn(data) })}
            </Text>
            <Row>
              <EnabledTag enabled={r.enabled} />
              <Text variant="caption" color={alert ? 'danger' : 'muted'} align="right" grow>
                {routineFooter(r, missing, failures)}
              </Text>
            </Row>
          </Card>
        );
      })}
      {readyButton}
      <Text variant="caption" color="muted">
        {HOW_TO}
      </Text>
    </>
  );
}

export function EnabledTag({ enabled }: { enabled: boolean }) {
  return <Tag label={enabled ? 'Ativa' : 'Desativada'} tone={enabled ? 'strong' : 'outline'} align="center" />;
}
