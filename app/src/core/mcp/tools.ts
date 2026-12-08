import type { SQLiteDatabase } from 'expo-sqlite';
import type { AgentTool } from '@/agent/agent';
import { NO_HOOKS, type HookDispatcher } from '@/agent/hooks';
import { withHooks } from '../hooks';
import type { PluginContext, Tool, ToolResult } from '../plugin';
import { describeMcpError, isUnauthorized, type McpConnection } from './client';
import { loginNeededReply, loginSurface } from './loginSurface';
import { DEFAULT_MCP_DEPS, type McpDeps } from './deps';
import { mcpModelName } from './names';
import { getServer, offeredTools, removeServer, setRefreshError, syncTools, type McpServer, type McpTool } from './store';

/** The server's description goes to the model in every turn; long ones are cut. */
const MAX_DESCRIPTION = 1000;
/** A session left unused this long is closed; the next call opens another. */
export const IDLE_CLOSE_MS = 60_000;

/** What an `ask` tool replies where nobody can approve: a voice session that is not saved (ADR 0013). */
export const NEEDS_CHAT = 'Isso precisa da sua aprovação. Peça pelo chat do Edji.';

type Pooled = { key: string; connection: Promise<McpConnection>; timer: ReturnType<typeof setTimeout> | null };

/** Open sessions by server, shared by the turns of this JS runtime. */
const pool = new Map<string, Pooled>();

/**
 * The server's session, opened on first use and closed after [IDLE_CLOSE_MS]
 * without calls. A new URL or token opens a new one. A failed open is
 * forgotten, so the next call tries again.
 */
async function sessionFor(server: McpServer, deps: McpDeps, signal?: AbortSignal): Promise<McpConnection> {
  const token = await deps.loadToken(server.id);
  const key = `${server.url}\n${token ?? ''}`;
  let entry = pool.get(server.id);
  if (entry && entry.key !== key) {
    drop(server.id, entry);
    entry = undefined;
  }
  if (!entry) {
    const created: Pooled = { key, connection: deps.connect(server, token, signal), timer: null };
    created.connection.catch(() => drop(server.id, created));
    pool.set(server.id, created);
    entry = created;
  }
  if (entry.timer) clearTimeout(entry.timer);
  const current = entry;
  current.timer = setTimeout(() => drop(server.id, current), IDLE_CLOSE_MS);
  return current.connection;
}

/** Forgets [entry] if it is still the server's session, stops its timer and closes it. */
function drop(serverId: string, entry: Pooled): void {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  if (pool.get(serverId) === entry) pool.delete(serverId);
  void entry.connection.then((c) => c.close()).catch(() => {});
}

/** Closes every open session; tests and a removed server. */
export async function closeMcpSessions(serverId?: string): Promise<void> {
  const entries = [...pool.entries()].filter(([id]) => serverId === undefined || id === serverId);
  for (const [id, e] of entries) {
    drop(id, e);
    await e.connection.catch(() => {});
  }
}

/** One call on the server. Never throws: a failure is a short reply naming the server. */
async function callOnServer(server: McpServer, tool: McpTool, args: Record<string, unknown>, deps: McpDeps, signal?: AbortSignal): Promise<ToolResult> {
  try {
    const session = await sessionFor(server, deps, signal);
    return await session.callTool(tool.name, args, signal);
  } catch (e) {
    // A dead session (expired, server restarted) is dropped so the next call reconnects.
    await closeMcpSessions(server.id);
    // 401 on a server that signs in with OAuth, or has no token: ask for the login in the conversation (ADR 0038).
    if (isUnauthorized(e) && (server.auth === 'oauth' || !(await deps.loadToken(server.id)))) {
      const expired = server.auth === 'oauth';
      return { ok: false, reply: loginNeededReply(server, expired), surface: loginSurface(server, expired) };
    }
    return { ok: false, reply: describeMcpError(e, server.name) };
  }
}

export type McpToolOptions = {
  /** Plugin hooks (ADR 0011): MCP calls go through `tool.before` and `tool.after` like any other. */
  hooks?: HookDispatcher;
  /**
   * Whether a paused call can wait for the person: a saved conversation. Off
   * (an unsaved voice session), `ask` tools reply [NEEDS_CHAT] and never run.
   */
  approvals: boolean;
  deps?: McpDeps;
};

/**
 * The MCP tools the model may call in a turn (ADR 0013): from the stored
 * list, without the network; sessions open on the first call. `ask` tools
 * pause the turn for approval. Never for routines, titles or memory.
 */
export async function mcpTools(db: SQLiteDatabase, { hooks = NO_HOOKS, approvals, deps = DEFAULT_MCP_DEPS }: McpToolOptions): Promise<AgentTool[]> {
  const offered = await offeredTools(db);
  const seen = new Set<string>();
  const out: AgentTool[] = [];
  for (const { server, tool } of offered) {
    const name = mcpModelName(server.id, tool.name);
    if (seen.has(name)) continue; // two names that clean up the same: the first wins
    seen.add(name);
    const ask = tool.access === 'ask';
    const wrapped = withHooks<Record<string, unknown>>(
      {
        name,
        label: tool.title ?? tool.name,
        description: describe(server, tool),
        parameters: tool.parameters,
        run: async (params, _ctx, call) => {
          if (ask && !approvals) return { ok: false, reply: NEEDS_CHAT };
          return callOnServer(server, tool, params, deps, call?.signal);
        },
      } satisfies Tool<Record<string, unknown>>,
      hooks,
    );
    out.push({
      name,
      modelName: name,
      description: wrapped.description,
      parameters: wrapped.parameters,
      ...(ask && approvals ? { needsApproval: true } : {}),
      execute: (params, call) => wrapped.run(params, NO_CONTEXT, call),
    });
  }
  return out;
}

/** MCP tools have no plugin: their handlers never read the context. */
const NO_CONTEXT = {} as PluginContext;

function describe(server: McpServer, tool: McpTool): string {
  const text = `[${server.name}, via MCP] ${tool.description}`.trim();
  return text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text;
}

/**
 * Reads the server's tool list into the store (ADR 0013). Only on the
 * person's tap: it is a network call. Returns null when it worked, or the
 * short reason it didn't, which is also stored on the server.
 */
export async function refreshServerTools(
  db: SQLiteDatabase,
  serverId: string,
  { deps = DEFAULT_MCP_DEPS, now = Date.now }: { deps?: McpDeps; now?(): number } = {},
): Promise<string | null> {
  const server = await getServer(db, serverId);
  if (!server) return 'Servidor não encontrado.';
  try {
    const session = await sessionFor(server, deps);
    await syncTools(db, serverId, await session.listTools(), now());
    return null;
  } catch (e) {
    await closeMcpSessions(serverId);
    const reason = isUnauthorized(e) && server.auth === 'oauth' ? `O login do ${server.name} expirou. Entre de novo.` : describeMcpError(e, server.name);
    await setRefreshError(db, serverId, reason);
    return reason;
  }
}

/** Deletes the server, its tools, its token and its open session (ADR 0013). */
export async function deleteServer(db: SQLiteDatabase, serverId: string, deps: McpDeps = DEFAULT_MCP_DEPS): Promise<void> {
  await closeMcpSessions(serverId);
  await removeServer(db, serverId);
  await deps.saveToken(serverId, '');
  await deps.oauth?.save(serverId, null);
  await deps.oauth?.saveClient(serverId, null);
}
