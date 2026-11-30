import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { McpServerForm, type ServerDraft } from '@/components/mcp/McpServerForm';
import { McpToolRow } from '@/components/mcp/McpToolRow';
import { settingsStyles } from '@/components/settings/styles';
import { getDb } from '@/core/db';
import { DEFAULT_MCP_DEPS } from '@/core/mcp/deps';
import { MCP_PRESETS, type McpPreset } from '@/core/mcp/presets';
import { addServer, setServerEnabled, setToolAccess, updateServer, type McpAccess } from '@/core/mcp/store';
import { deleteServer, refreshServerTools } from '@/core/mcp/tools';
import { useMcp, type McpServerWithTools } from '@/hooks/useMcp';
import { useTheme } from '@/theme';

type Mode =
  | { kind: 'list' }
  | { kind: 'form'; editing: McpServerWithTools | null; preset: McpPreset | null }
  | { kind: 'detail'; id: string };

/**
 * MCP servers (ADR 0013): add one, see its tools and choose, for each, if the
 * agent can't see it, must ask before each use, or may use it on its own.
 */
export function McpScreen() {
  const t = useTheme();
  const { servers } = useMcp();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [refreshing, setRefreshing] = useState<string | null>(null);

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
        setMode({ kind: 'detail', id: editing.id });
        return null;
      }
      const server = await addServer(db, draft);
      await DEFAULT_MCP_DEPS.saveToken(server.id, draft.token);
      setMode({ kind: 'detail', id: server.id });
      void refresh(server.id); // adding is the tap that asks for the list
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Não deu para salvar.';
    }
  };

  if (!servers) return null;

  if (mode.kind === 'form') {
    const initial: ServerDraft = mode.editing
      ? { name: mode.editing.name, url: mode.editing.url, token: '' }
      : { name: mode.preset?.name ?? '', url: mode.preset?.url ?? '', token: '' };
    return (
      <ScrollView contentContainerStyle={settingsStyles.root} keyboardShouldPersistTaps="handled">
        <Text style={[settingsStyles.section, { color: t.muted }]}>{mode.editing ? 'Editar servidor' : 'Novo servidor'}</Text>
        <McpServerForm
          initial={initial}
          editing={mode.editing !== null}
          tokenHint={mode.preset?.tokenHint ?? MCP_PRESETS.find((p) => p.url === mode.editing?.url)?.tokenHint}
          onSave={(d) => save(d, mode.editing)}
          onCancel={() => setMode(mode.editing ? { kind: 'detail', id: mode.editing.id } : { kind: 'list' })}
        />
      </ScrollView>
    );
  }

  const selected = mode.kind === 'detail' ? servers.find((s) => s.id === mode.id) : undefined;
  if (selected) {
    return (
      <ServerDetail
        server={selected}
        refreshing={refreshing === selected.id}
        onRefresh={() => refresh(selected.id)}
        onEdit={() => setMode({ kind: 'form', editing: selected, preset: null })}
        onBack={() => setMode({ kind: 'list' })}
        onRemoved={() => setMode({ kind: 'list' })}
      />
    );
  }

  const presets = MCP_PRESETS.filter((p) => !servers.some((s) => s.url === p.url));
  return (
    <ScrollView contentContainerStyle={settingsStyles.root}>
      <Text style={[settingsStyles.hint, { color: t.muted, marginTop: 16 }]}>
        Servidores MCP dão novas ferramentas ao agente. Cada ferramenta começa desligada: você escolhe o que ele pode usar e o que precisa da
        sua aprovação.
      </Text>
      {servers.length > 0 && <Text style={[settingsStyles.section, { color: t.muted }]}>Servidores</Text>}
      {servers.map((s) => {
        const on = s.tools.filter((x) => x.access !== 'off').length;
        return (
          <Pressable
            key={s.id}
            onPress={() => setMode({ kind: 'detail', id: s.id })}
            accessibilityRole="button"
            style={[settingsStyles.card, styles.server, { backgroundColor: t.surface }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[settingsStyles.label, { color: t.text, fontWeight: '700' }]}>{s.name}</Text>
              <Text style={[settingsStyles.meta, { color: s.lastError ? t.danger : t.muted }]} numberOfLines={2}>
                {s.lastError ?? (s.refreshedAt === null ? 'Ferramentas ainda não lidas' : `${on} de ${s.tools.length} ferramentas em uso`)}
              </Text>
            </View>
            <Text style={[styles.chevron, { color: t.muted }]}>{s.enabled ? '›' : 'desligado ›'}</Text>
          </Pressable>
        );
      })}
      <Text style={[settingsStyles.section, { color: t.muted }]}>Adicionar</Text>
      <View style={[settingsStyles.card, { backgroundColor: t.surface }]}>
        {presets.map((p) => (
          <Pressable key={p.id} onPress={() => setMode({ kind: 'form', editing: null, preset: p })} accessibilityRole="button" style={styles.add}>
            <Text style={[settingsStyles.label, { color: t.accent, fontWeight: '700' }]}>+ {p.name}</Text>
            <Text style={[settingsStyles.meta, { color: t.muted }]}>Abrir issues e ler o que já existe</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setMode({ kind: 'form', editing: null, preset: null })} accessibilityRole="button" style={styles.add}>
          <Text style={[settingsStyles.label, { color: t.accent, fontWeight: '700' }]}>+ Outro servidor</Text>
          <Text style={[settingsStyles.meta, { color: t.muted }]}>Qualquer servidor MCP remoto, por https</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

type DetailProps = {
  server: McpServerWithTools;
  refreshing: boolean;
  onRefresh(): void;
  onEdit(): void;
  onBack(): void;
  onRemoved(): void;
};

/** One server: on/off, the tool list with each tool's access, refresh, edit and remove. */
function ServerDetail({ server, refreshing, onRefresh, onEdit, onBack, onRemoved }: DetailProps) {
  const t = useTheme();
  const setAccess = async (name: string, access: McpAccess) => setToolAccess(await getDb(), server.id, name, access);
  const toggle = async (enabled: boolean) => setServerEnabled(await getDb(), server.id, enabled);
  const remove = () =>
    Alert.alert(`Remover ${server.name}?`, 'O token e as escolhas de cada ferramenta saem do aparelho.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          await deleteServer(await getDb(), server.id);
          onRemoved();
        },
      },
    ]);

  return (
    <ScrollView contentContainerStyle={settingsStyles.root}>
      <Pressable onPress={onBack} accessibilityRole="button" hitSlop={8} style={{ marginTop: 12 }}>
        <Text style={{ color: t.accent, fontWeight: '700' }}>‹ Servidores</Text>
      </Pressable>
      <View style={[settingsStyles.card, { backgroundColor: t.surface, marginTop: 12 }]}>
        <View style={settingsStyles.statusRow}>
          <View style={{ flex: 1 }}>
            <Text style={[settingsStyles.label, { color: t.text, fontWeight: '700' }]}>{server.name}</Text>
            <Text style={[settingsStyles.meta, { color: t.muted }]} numberOfLines={1}>
              {server.url}
            </Text>
          </View>
          <Switch value={server.enabled} onValueChange={toggle} trackColor={{ true: t.accent }} accessibilityLabel={`Usar ${server.name}`} />
        </View>
        {server.lastError && <Text style={[settingsStyles.hint, { color: t.danger }]}>{server.lastError}</Text>}
        <View style={styles.actions}>
          <Pressable
            onPress={onRefresh}
            disabled={refreshing}
            accessibilityRole="button"
            style={[settingsStyles.button, { borderColor: t.heroBg, flexDirection: 'row', gap: 8 }]}
          >
            {refreshing && <ActivityIndicator size="small" color={t.accent} />}
            <Text style={{ color: t.text, fontWeight: '700' }}>{refreshing ? 'Lendo…' : 'Atualizar ferramentas'}</Text>
          </Pressable>
          <Pressable onPress={onEdit} accessibilityRole="button" style={[settingsStyles.button, { borderColor: t.line }]}>
            <Text style={{ color: t.text, fontWeight: '700' }}>Editar</Text>
          </Pressable>
        </View>
        <Text style={[settingsStyles.hint, { color: t.muted }]}>
          A lista de ferramentas só é lida do servidor quando você toca em Atualizar. O que o agente manda numa chamada vai para esse servidor.
        </Text>
      </View>

      <Text style={[settingsStyles.section, { color: t.muted }]}>Ferramentas</Text>
      <View style={[settingsStyles.card, { backgroundColor: t.surface, gap: 0 }]}>
        {server.tools.length === 0 ? (
          <Text style={[settingsStyles.hint, { color: t.muted }]}>
            {server.refreshedAt === null ? 'Toque em Atualizar ferramentas para ler o que o servidor oferece.' : 'O servidor não oferece ferramentas.'}
          </Text>
        ) : (
          server.tools.map((tool, i) => (
            <View key={tool.name}>
              {i > 0 && <View style={[settingsStyles.divider, { backgroundColor: t.line }]} />}
              <McpToolRow tool={tool} onAccess={(a) => setAccess(tool.name, a)} />
            </View>
          ))
        )}
      </View>
      <Text style={[settingsStyles.hint, { color: t.muted, marginTop: 8 }]}>
        Os selos vêm do próprio servidor e podem estar errados. Na dúvida, use Perguntar.
      </Text>

      <Pressable onPress={remove} accessibilityRole="button" style={[settingsStyles.button, styles.remove, { borderColor: t.danger }]}>
        <Text style={{ color: t.danger, fontWeight: '700' }}>Remover servidor</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  server: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  chevron: { fontSize: 14 },
  add: { paddingVertical: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  remove: { alignSelf: 'flex-start', marginTop: 24 },
});
