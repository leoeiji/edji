import { missingPermissions, permissionById } from '@/core/permissions';
import { Card, Row, Tag, Text } from '@/ui';
import { ACTION_CATALOG, STEP_CATALOG, TRIGGER_CATALOG, type CatalogEntry } from '../catalog';
import { MAX_ACTIONS, MAX_STEPS } from '../types';
import type { RoutinesData } from '../useRoutines';

export type CatalogKind = 'triggers' | 'steps' | 'actions';

const CATALOGS: Record<CatalogKind, { intro: string; entries: CatalogEntry<string>[] }> = {
  triggers: { intro: 'O que faz uma rotina disparar. Cada rotina tem um gatilho.', entries: TRIGGER_CATALOG },
  steps: {
    intro: `O que a rotina faz com o que o gatilho entregou, antes das ações. Até ${MAX_STEPS} etapas, em ordem. O Edji escreve as etapas a partir dos exemplos que você dá.`,
    entries: STEP_CATALOG,
  },
  actions: { intro: `O que a rotina faz quando dispara. Até ${MAX_ACTIONS} ações por rotina, em ordem.`, entries: ACTION_CATALOG },
};

/** What the agent can use to build a routine, with the permissions each one needs. */
export function Catalog({ kind, statuses }: { kind: CatalogKind; statuses: RoutinesData['statuses'] }) {
  const { intro, entries } = CATALOGS[kind];
  return (
    <>
      <Text color="muted">{intro}</Text>
      {entries.map((e) => {
        const missing = missingPermissions(e.permissions, statuses);
        return (
          <Card key={e.kind} gap="sm">
            <Text variant="label">{e.title}</Text>
            <Text variant="caption" color="muted">
              {e.summary}
            </Text>
            {e.note && (
              <Text variant="caption" color="muted">
                {e.note}
              </Text>
            )}
            {e.permissions.length > 0 && (
              <Row wrap>
                {e.permissions.map((id) => {
                  const ok = !missing.includes(id);
                  return <Tag key={id} label={`${ok ? '✓ ' : 'Falta: '}${permissionById(id).label}`} tone={ok ? 'outline' : 'danger'} />;
                })}
              </Row>
            )}
          </Card>
        );
      })}
    </>
  );
}
