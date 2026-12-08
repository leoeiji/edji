import { getDb } from '@/core/db';
import { setServerEnabled, setToolAccess, type McpAccess } from '@/core/mcp/store';
import { deleteServer } from '@/core/mcp/tools';
import { formatWhen } from '@/core/when';
import { Actions, BackLink, Button, Card, Confirm, KeyValue, Screen, Section, Stack, SwitchItem, Tag, Text } from '@/ui';
import type { McpServerWithTools } from '../useMcp';
import { McpToolRow } from './McpToolRow';

type Props = {
  server: McpServerWithTools;
  refreshing: boolean;
  onRefresh(): void;
  onEdit(): void;
  onBack(): void;
  onRemoved(): void;
  /** Opens the login sheet (ADR 0038). */
  onLogin(): void;
  /** Drops the OAuth login; the server and each tool's access stay. */
  onLogout(): void;
};

/** One server: on/off, the tool list with each tool's access, refresh, edit and remove. */
export function ServerDetail({ server, refreshing, onRefresh, onEdit, onBack, onRemoved, onLogin, onLogout }: Props) {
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

      <Section title="Login" card={false}>
        <Card>
          {server.oauth ? (
            <Stack gap="sm">
              <Tag label={server.oauth.needsLogin ? 'Precisa entrar' : 'Conectado por login'} tone={server.oauth.needsLogin ? 'danger' : 'strong'} />
              <KeyValue label="Permissões" value={server.oauth.scopes.length ? server.oauth.scopes.join(', ') : 'as padrão do servidor'} />
              <KeyValue label="Entrou em" value={formatWhen(server.oauth.signedInAt)} />
              <KeyValue label="Acesso guardado" value="no cofre do aparelho" />
              <Actions>
                {server.oauth.needsLogin ? <Button size="sm" label="Entrar de novo" onPress={onLogin} /> : null}
                <Confirm label="Desconectar" confirm="Desconectar" question={`Desconectar o ${server.name}? As ferramentas e as suas escolhas ficam; o login sai do aparelho.`} onConfirm={async () => onLogout()} />
              </Actions>
            </Stack>
          ) : (
            <Stack gap="sm">
              <Text variant="caption" color="muted">
                Este servidor usa token. Se ele aceita login, dá para entrar sem colar nada.
              </Text>
              <Actions>
                <Button role="secondary" size="sm" label="Entrar com login" onPress={onLogin} />
              </Actions>
            </Stack>
          )}
        </Card>
      </Section>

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
