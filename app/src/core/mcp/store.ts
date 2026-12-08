import type { SQLiteDatabase } from 'expo-sqlite';
import { emitChanged } from '../events';
import type { Migration, ParameterSchema } from '../plugin';

/** Schema id of the MCP tables in `plugin_schema`; the `_` keeps it apart from plugin ids. */
export const MCP_SCHEMA_ID = '_mcp';

/** Topic of `onChanged` when a server or a tool's access changes. */
export const MCP_TOPIC = '_mcp';

/**
 * MCP servers and their tools (ADR 0013). The tool list is a copy of the
 * server's, refreshed only when the person asks; turns read it from here,
 * without the network. The token lives in the secure store, never here.
 */
export const MCP_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE mcp_servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        auth TEXT NOT NULL DEFAULT 'bearer',
        refreshed_at INTEGER,
        last_error TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE mcp_tools (
        server_id TEXT NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        title TEXT,
        description TEXT NOT NULL,
        input_schema TEXT NOT NULL,
        read_only INTEGER,
        destructive INTEGER,
        access TEXT NOT NULL DEFAULT 'off',
        PRIMARY KEY (server_id, name)
      );
    `,
  },
];

/** `off`: the model never sees it; `ask`: each call waits for the person; `allow`: runs on its own. */
export type McpAccess = 'off' | 'ask' | 'allow';

export const MCP_ACCESS: McpAccess[] = ['off', 'ask', 'allow'];

export type McpServer = {
  /** Slug of the name, `[a-z0-9-]`: part of the names the model sees. */
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  /** How the server is signed in: a token the person pasted, or OAuth (ADR 0038). */
  auth: 'bearer' | 'oauth';
  /** When the tool list was last read from the server; null before the first time. */
  refreshedAt: number | null;
  /** Short Portuguese reason the last refresh failed, or null. */
  lastError: string | null;
  createdAt: number;
};

export type McpTool = {
  serverId: string;
  name: string;
  title: string | null;
  description: string;
  parameters: ParameterSchema;
  /** The server's own hints: untrusted, shown to the person, never used to grant access. */
  readOnly: boolean | null;
  destructive: boolean | null;
  access: McpAccess;
};

/** A tool as the server lists it, before the person picked its access. */
export type DiscoveredTool = Omit<McpTool, 'serverId' | 'access'>;

type ServerRow = {
  id: string;
  name: string;
  url: string;
  enabled: number;
  auth: string;
  refreshed_at: number | null;
  last_error: string | null;
  created_at: number;
};

type ToolRow = {
  server_id: string;
  name: string;
  title: string | null;
  description: string;
  input_schema: string;
  read_only: number | null;
  destructive: number | null;
  access: McpAccess;
};

const toServer = (r: ServerRow): McpServer => ({
  id: r.id,
  name: r.name,
  url: r.url,
  enabled: r.enabled === 1,
  auth: r.auth === 'oauth' ? 'oauth' : 'bearer',
  refreshedAt: r.refreshed_at,
  lastError: r.last_error,
  createdAt: r.created_at,
});

const EMPTY_SCHEMA: ParameterSchema = { type: 'object', properties: {} };

function toTool(r: ToolRow): McpTool {
  let parameters = EMPTY_SCHEMA;
  try {
    const parsed: unknown = JSON.parse(r.input_schema);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) parameters = parsed as ParameterSchema;
  } catch {
    // A broken row still lists the tool, with no parameters.
  }
  return {
    serverId: r.server_id,
    name: r.name,
    title: r.title,
    description: r.description,
    parameters,
    readOnly: r.read_only === null ? null : r.read_only === 1,
    destructive: r.destructive === null ? null : r.destructive === 1,
    access: MCP_ACCESS.includes(r.access) ? r.access : 'off',
  };
}

const MAX_SERVER_ID = 20;

/** `GitHub Edji` → `github-edji`: lowercase, no accents, letters and digits joined by `-`. */
export function serverSlug(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SERVER_ID)
    .replace(/-+$/, '');
  return slug || 'mcp';
}

/** A short Portuguese reason the server can't be saved, or null. Only `https`: the token must not travel in the clear. */
export function validateServer(input: { name: string; url: string }): string | null {
  if (!input.name.trim()) return 'Dê um nome ao servidor.';
  let url: URL;
  try {
    url = new URL(input.url.trim());
  } catch {
    return 'O endereço não parece uma URL.';
  }
  if (url.protocol !== 'https:') return 'Use um endereço https.';
  return null;
}

export async function listServers(db: SQLiteDatabase): Promise<McpServer[]> {
  const rows = await db.getAllAsync<ServerRow>('SELECT * FROM mcp_servers ORDER BY created_at, id');
  return rows.map(toServer);
}

export async function getServer(db: SQLiteDatabase, id: string): Promise<McpServer | null> {
  const r = await db.getFirstAsync<ServerRow>('SELECT * FROM mcp_servers WHERE id = ?', id);
  return r ? toServer(r) : null;
}

/** Adds a server, on, with no tools yet. The id is the name's slug, numbered when taken. Throws on bad input. */
export async function addServer(db: SQLiteDatabase, input: { name: string; url: string }, now = Date.now()): Promise<McpServer> {
  const error = validateServer(input);
  if (error) throw new Error(error);
  const base = serverSlug(input.name);
  let id = base;
  for (let n = 2; await getServer(db, id); n++) id = `${base.slice(0, MAX_SERVER_ID - String(n).length - 1)}-${n}`;
  await db.runAsync(
    'INSERT INTO mcp_servers (id, name, url, enabled, created_at) VALUES (?, ?, ?, 1, ?)',
    id,
    input.name.trim(),
    input.url.trim(),
    now,
  );
  emitChanged(MCP_TOPIC);
  return (await getServer(db, id))!;
}

/**
 * Renames or moves a server. A new URL turns every tool off: the same name
 * may do something else on another server, so the person picks again.
 */
export async function updateServer(db: SQLiteDatabase, id: string, input: { name: string; url: string }): Promise<void> {
  const error = validateServer(input);
  if (error) throw new Error(error);
  const before = await getServer(db, id);
  await db.runAsync('UPDATE mcp_servers SET name = ?, url = ? WHERE id = ?', input.name.trim(), input.url.trim(), id);
  if (before && before.url !== input.url.trim()) await db.runAsync("UPDATE mcp_tools SET access = 'off' WHERE server_id = ?", id);
  emitChanged(MCP_TOPIC);
}

export async function setServerEnabled(db: SQLiteDatabase, id: string, enabled: boolean): Promise<void> {
  await db.runAsync('UPDATE mcp_servers SET enabled = ? WHERE id = ?', enabled ? 1 : 0, id);
  emitChanged(MCP_TOPIC);
}

/** Marks how the server signs in (ADR 0038). The credentials themselves live in the secure store. */
export async function setServerAuth(db: SQLiteDatabase, id: string, auth: 'bearer' | 'oauth'): Promise<void> {
  await db.runAsync('UPDATE mcp_servers SET auth = ? WHERE id = ?', auth, id);
  emitChanged(MCP_TOPIC);
}

/** Deletes the server and its tools. The caller deletes the token. */
export async function removeServer(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM mcp_tools WHERE server_id = ?', id);
  await db.runAsync('DELETE FROM mcp_servers WHERE id = ?', id);
  emitChanged(MCP_TOPIC);
}

export async function listServerTools(db: SQLiteDatabase, serverId: string): Promise<McpTool[]> {
  const rows = await db.getAllAsync<ToolRow>('SELECT * FROM mcp_tools WHERE server_id = ? ORDER BY name', serverId);
  return rows.map(toTool);
}

/** Tools the model may see in a turn: on servers that are on, with access `ask` or `allow`. */
export async function offeredTools(db: SQLiteDatabase): Promise<{ server: McpServer; tool: McpTool }[]> {
  const servers = new Map((await listServers(db)).filter((s) => s.enabled).map((s) => [s.id, s]));
  if (servers.size === 0) return [];
  const rows = await db.getAllAsync<ToolRow>("SELECT * FROM mcp_tools WHERE access != 'off' ORDER BY server_id, name");
  return rows.flatMap((r) => {
    const server = servers.get(r.server_id);
    return server ? [{ server, tool: toTool(r) }] : [];
  });
}

export async function setToolAccess(db: SQLiteDatabase, serverId: string, name: string, access: McpAccess): Promise<void> {
  await db.runAsync('UPDATE mcp_tools SET access = ? WHERE server_id = ? AND name = ?', access, serverId, name);
  emitChanged(MCP_TOPIC);
}

/**
 * Replaces the stored list with what the server listed now. Known tools keep
 * their access, new ones come in `off` and the ones the server dropped go.
 */
export async function syncTools(db: SQLiteDatabase, serverId: string, tools: DiscoveredTool[], now = Date.now()): Promise<void> {
  const names = new Set(tools.map((t) => t.name));
  for (const old of await listServerTools(db, serverId)) {
    if (!names.has(old.name)) await db.runAsync('DELETE FROM mcp_tools WHERE server_id = ? AND name = ?', serverId, old.name);
  }
  for (const t of tools) {
    await db.runAsync(
      `INSERT INTO mcp_tools (server_id, name, title, description, input_schema, read_only, destructive, access)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'off')
       ON CONFLICT(server_id, name) DO UPDATE SET
         title = excluded.title, description = excluded.description, input_schema = excluded.input_schema,
         read_only = excluded.read_only, destructive = excluded.destructive`,
      serverId,
      t.name,
      t.title,
      t.description,
      JSON.stringify(t.parameters),
      t.readOnly === null ? null : t.readOnly ? 1 : 0,
      t.destructive === null ? null : t.destructive ? 1 : 0,
    );
  }
  await db.runAsync('UPDATE mcp_servers SET refreshed_at = ?, last_error = NULL WHERE id = ?', now, serverId);
  emitChanged(MCP_TOPIC);
}

export async function setRefreshError(db: SQLiteDatabase, serverId: string, error: string): Promise<void> {
  await db.runAsync('UPDATE mcp_servers SET last_error = ? WHERE id = ?', error, serverId);
  emitChanged(MCP_TOPIC);
}
