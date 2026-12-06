import { askEdji } from '@/core/events';
import { missingPermissions, permissionById } from '@/core/permissions';
import { BackLink, Button, IconTile, KeyValue, Mark, Row, Section, Stack, Text } from '@/ui';
import { READY_CATEGORIES, readyMessage, readyPermissions, readyUsesNetwork, type ReadyPart, type ReadyRoutine } from '../ready';
import type { RoutinesData } from '../useRoutines';

type Props = { routine: ReadyRoutine; statuses: RoutinesData['statuses']; onBack(): void };

/**
 * A ready routine before adding it (ADR 0029, Figma 5h · B5): Quando, Se and
 * Faça, what the Edji will ask, and the permissions it will need. The button
 * sends the request to the chat; nothing is saved from here.
 */
export function ReadyDetail({ routine: r, statuses, onBack }: Props) {
  const permissions = readyPermissions(r);
  const missing = missingPermissions(permissions, statuses);
  const category = r.group ?? READY_CATEGORIES.find((c) => c.id === r.category)?.title ?? '';
  return (
    <>
      <BackLink label="Rotinas prontas" onPress={onBack} />
      <Row gap="md">
        <IconTile name={r.icon} size={44} />
        <Stack gap="xs" grow>
          <Text variant="title">{r.title}</Text>
          <Text variant="caption" color="muted">
            {readyUsesNetwork(r) ? `${category} · usa o modelo, com o opt-in das rotinas` : `${category} · roda no aparelho, sem internet`}
          </Text>
        </Stack>
      </Row>
      <Text>{r.summary}</Text>
      {r.note && (
        <Text variant="caption" color="muted">
          {r.note}
        </Text>
      )}

      <Section title="Como fica">
        <Part label="Quando" part={r.when} />
        {r.if && <Part label="Se" part={r.if} />}
        {r.does.map((d, i) => (
          <Part key={i} label={i === 0 ? 'Faça' : 'E'} part={d} />
        ))}
      </Section>

      {permissions.length > 0 && (
        <Section title="Vai precisar de">
          {permissions.map((id) => {
            const ok = !missing.includes(id);
            return (
              <Row key={id}>
                <Mark state={ok ? 'done' : 'missing'} label={ok ? 'Permitida' : 'Falta'} />
                <Text grow>{permissionById(id).label}</Text>
                <Text variant="caption" color="muted">
                  {ok ? 'Permitido' : 'O Edji avisa'}
                </Text>
              </Row>
            );
          })}
        </Section>
      )}

      <Button label="Adicionar com o Edji" full onPress={() => askEdji(readyMessage(r))} accessibilityHint="Abre o chat e manda o pedido" />
      <Text variant="caption" color="muted" align="center">
        Abre o chat e manda o pedido. O Edji pergunta o que faltar.
      </Text>
    </>
  );
}

function Part({ label, part }: { label: string; part: ReadyPart }) {
  return <KeyValue label={label} value={part.text} note={part.ask} />;
}
