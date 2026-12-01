import { PERMISSION_GROUPS, PERMISSIONS, type Permission, type PermissionStatus } from '@/core/permissions';
import { Button, ListItem, Mark, Screen, Section, Text } from '@/ui';
import { usePermissions } from './usePermissions';

const GALAXY_PATH =
  'No Galaxy: Configurações → Recursos avançados → Botão lateral → Pressionar e manter → Assistente digital. O menu de desligar passa a ficar no painel rápido.';

/** Every device permission Edji uses, grouped, with a way to grant what is missing (ADR 0005). */
export function PermissionsScreen() {
  const { statuses, request } = usePermissions();
  const known = statuses ? PERMISSIONS.filter((p) => statuses[p.id] !== 'unavailable') : [];
  const missing = known.filter((p) => statuses?.[p.id] === 'denied').length;

  return (
    <Screen>
      <Text color="muted">
        {missing === 0 ? 'Tudo permitido.' : `Faltam ${missing} de ${known.length}.`} Cada rotina diz o que precisa; sem a permissão, ela não
        roda e o Edji avisa.
      </Text>
      {PERMISSION_GROUPS.map((g) => (
        <Section key={g.id} title={g.title} footnote={g.id === 'voice' ? GALAXY_PATH : undefined}>
          {PERMISSIONS.filter((p) => p.group === g.id).map((p) => (
            <PermissionItem key={p.id} permission={p} status={statuses?.[p.id] ?? null} onRequest={() => request(p.id)} />
          ))}
        </Section>
      ))}
    </Screen>
  );
}

type ItemProps = { permission: Permission; status: PermissionStatus | null; onRequest(): void };

function PermissionItem({ permission: p, status, onRequest }: ItemProps) {
  const mark =
    status === 'granted' ? (
      <Mark state="done" label="Permitida" />
    ) : status === 'denied' ? (
      <Mark state="missing" label="Faltando" />
    ) : (
      <Mark state="off" label={status === null ? 'Verificando' : 'Indisponível'} />
    );
  return (
    <ListItem
      align="flex-start"
      title={p.label}
      detail={`${p.recommended ? 'Recomendada. ' : ''}${p.reason}${status === 'unavailable' ? ' Indisponível neste aparelho.' : ''}`}
      leading={mark}
      trailing={
        status === 'denied' && (
          <Button
            role="secondary"
            size="sm"
            onCard
            label={p.kind === 'runtime' ? 'Permitir' : 'Configurar'}
            accessibilityHint={p.label}
            onPress={onRequest}
          />
        )
      }
    />
  );
}
