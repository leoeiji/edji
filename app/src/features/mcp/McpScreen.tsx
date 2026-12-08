import { useState } from 'react';
import { getDb } from '@/core/db';
import { DEFAULT_MCP_DEPS } from '@/core/mcp/deps';
import { MCP_PRESETS, type McpPreset } from '@/core/mcp/presets';
import { addServer, updateServer } from '@/core/mcp/store';
import { refreshServerTools } from '@/core/mcp/tools';
import { Card, Icon, ListItem, Screen, Section, Text } from '@/ui';
import { McpServerForm, type ServerDraft } from './components/McpServerForm';
import { logoutServer, saveClientConfig } from '@/core/mcp/login';
import { ServerDetail } from './components/ServerDetail';
import { useMcp, type McpServerWithTools } from './useMcp';
import { useMcpLogin } from './useMcpLogin';

type Mode =
  | { kind: 'list' }
  | { kind: 'form'; editing: McpServerWithTools | null; preset: McpPreset | null }
  | { kind: 'detail'; id: string };

/**
 * MCP servers (ADR 0013): add one, see its tools and choose, for each, if the
 * agent can't see it, must ask before each use, or may use it on its own.
 */
export function McpScreen() {
  const { servers } = useMcp();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const login = useMcpLogin();

  const refresh = async (id: string) => {
    setRefreshing(id);
    await refreshServerTools(await getDb(), id);
    setRefreshing(null);
  };

  const save = async (draft: ServerDraft, editing: McpServerWithTools | null): Promise<string | null> => {
    const db = await getDb();
    try {
      if (editing) {
        await updateServer(db, editing.id, draft);
        if (draft.token.trim()) await DEFAULT_MCP_DEPS.saveToken(editing.id, draft.token);
        await saveClientConfig(editing.id, draft);
        setMode({ kind: 'detail', id: editing.id });
        return null;
      }
      const server = await addServer(db, draft);
      await DEFAULT_MCP_DEPS.saveToken(server.id, draft.token);
      await saveClientConfig(server.id, draft);
      setMode({ kind: 'detail', id: server.id });
      // No token: the server may want a login (ADR 0038). The sheet asks; a server that is open goes straight to the list.
      if (draft.token.trim()) void refresh(server.id);
      else if (draft.clientId.trim()) void login.start(server.id); // own client: the person wants the login
      else void login.start(server.id, { onOpen: () => void refresh(server.id) });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Não deu para salvar.';
    }
  };

  if (!servers) return null;

  if (mode.kind === 'form') {
    const initial: ServerDraft = mode.editing
      ? { name: mode.editing.name, url: mode.editing.url, token: '', clientId: '', clientSecret: '', scopes: '' }
      : { name: mode.preset?.name ?? '', url: mode.preset?.url ?? '', token: '', clientId: '', clientSecret: '', scopes: '' };
    return (
      <Screen>
        {login.element}
        <McpServerForm
          initial={initial}
          editing={mode.editing !== null}
          tokenHint={mode.preset?.tokenHint ?? MCP_PRESETS.find((p) => p.url === mode.editing?.url)?.tokenHint}
          onSave={(d) => save(d, mode.editing)}
          onCancel={() => setMode(mode.editing ? { kind: 'detail', id: mode.editing.id } : { kind: 'list' })}
        />
      </Screen>
    );
  }

  const selected = mode.kind === 'detail' ? servers.find((s) => s.id === mode.id) : undefined;
  if (selected) {
    return (
      <>
        <ServerDetail
          server={selected}
          refreshing={refreshing === selected.id}
          onRefresh={() => refresh(selected.id)}
          onEdit={() => setMode({ kind: 'form', editing: selected, preset: null })}
          onBack={() => setMode({ kind: 'list' })}
          onRemoved={() => setMode({ kind: 'list' })}
          onLogin={() => login.start(selected.id)}
          onLogout={async () => logoutServer(await getDb(), selected.id)}
        />
        {login.element}
      </>
    );
  }

  const presets = MCP_PRESETS.filter((p) => !servers.some((s) => s.url === p.url));
  const add = (title: string, detail: string, preset: McpPreset | null) => (
    <Card key={title} onPress={() => setMode({ kind: 'form', editing: null, preset })}>
      <ListItem title={title} detail={detail} leading={<Icon name="plus" />} />
    </Card>
  );
  return (
    <Screen>
      {login.element}
      <Text color="muted">
        Servidores MCP dão novas ferramentas ao agente. Cada ferramenta começa desligada: você escolhe o que ele pode usar e o que precisa da
        sua aprovação.
      </Text>
      {servers.length > 0 && (
        <Section title="Servidores" card={false}>
          {servers.map((s) => (
            <Card key={s.id} onPress={() => setMode({ kind: 'detail', id: s.id })}>
              <ListItem
                title={s.name}
                detail={serverLine(s)}
                detailColor={s.lastError || s.oauth?.needsLogin ? 'danger' : 'muted'}
                detailLines={2}
                trailing={<Icon name="right" size={20} color="muted" />}
              />
            </Card>
          ))}
        </Section>
      )}
      <Section title="Adicionar" card={false}>
        {presets.map((p) => add(p.name, 'Abrir issues e ler o que já existe', p))}
        {add('Outro servidor', 'Qualquer servidor MCP remoto, por https', null)}
      </Section>
    </Screen>
  );
}

function serverLine(s: McpServerWithTools): string {
  if (s.oauth?.needsLogin) return 'Precisa entrar: o login expirou';
  if (s.lastError) return s.lastError;
  const on = s.tools.filter((x) => x.access !== 'off').length;
  const tools = s.refreshedAt === null ? 'Ferramentas ainda não lidas' : `${on} de ${s.tools.length} ferramentas em uso`;
  return s.enabled ? tools : `Desligado · ${tools}`;
}
