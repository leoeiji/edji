import { getDb } from '@/core/db';
import { setServerEnabled, setToolAccess, type McpAccess } from '@/core/mcp/store';
import { deleteServer } from '@/core/mcp/tools';
import { Actions, BackLink, Button, Card, Confirm, Screen, Section, SwitchItem, Text } from '@/ui';
import type { McpServerWithTools } from '../useMcp';
import { McpToolRow } from './McpToolRow';

type Props = {
  server: McpServerWithTools;
  refreshing: boolean;
  onRefresh(): void;
  onEdit(): void;
  onBack(): void;
  onRemoved(): void;
};

/** One server: on/off, the tool list with each tool's access, refresh, edit and remove. */
export function ServerDetail({ server, refreshing, onRefresh, onEdit, onBack, onRemoved }: Props) {
  const setAccess = async (name: string, access: McpAccess) => setToolAccess(await getDb(), server.id, name, access);
  const toggle = async (enabled: boolean) => setServerEnabled(await getDb(), server.id, enabled);

  return (
    <Screen>
      <BackLink label="Servidores" onPress={onBack} />
      <Card>
        <SwitchItem title={server.name} detail={server.url} value={server.enabled} onChange={toggle} label={`Usar ${server.name}`} />
        {server.lastError && <Text color="danger">{server.lastError}</Text>}
        <Text variant="caption" color="muted">
          A lista de ferramentas só é lida do servidor quando você toca em Atualizar. O que o agente manda numa chamada vai para esse servidor.
        </Text>
        <Actions>
          <Button role="text" size="sm" label="Editar" onPress={onEdit} />
          <Button size="sm" label={refreshing ? 'Lendo...' : 'Atualizar ferramentas'} onPress={onRefresh} loading={refreshing} />
        </Actions>
      </Card>

      <Section title="Ferramentas" footnote="Os selos vêm do próprio servidor e podem estar errados. Na dúvida, use Perguntar.">
        {server.tools.length === 0 ? (
          <Text color="muted">
            {server.refreshedAt === null ? 'Toque em Atualizar ferramentas para ler o que o servidor oferece.' : 'O servidor não oferece ferramentas.'}
          </Text>
        ) : (
          server.tools.map((tool) => <McpToolRow key={tool.name} tool={tool} onAccess={(a) => setAccess(tool.name, a)} />)
        )}
      </Section>

      <Confirm
        label="Remover servidor"
        confirm="Remover"
        question={`Remover ${server.name}? O token e as escolhas de cada ferramenta saem do aparelho.`}
        onConfirm={async () => {
          await deleteServer(await getDb(), server.id);
          onRemoved();
        }}
      />
    </Screen>
  );
}
