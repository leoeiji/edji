import type { SQLiteDatabase } from 'expo-sqlite';
import { DEFAULT_MCP_DEPS, type McpDeps } from './deps';
import { OAUTH_ERRORS, applyClient, needsLogin, probeAuth, signIn, type McpOAuthRecord, type OAuthMetadata } from './oauth';
import { closeMcpSessions, refreshServerTools } from './tools';
import { setServerAuth, type McpServer } from './store';

/** What the server wants before the consent sheet: nothing, a login with these terms, or a reason it can't. */
export type LoginPlan = { kind: 'open' } | { kind: 'oauth'; metadata: OAuthMetadata } | { kind: 'unsupported'; reason: string };

/** Asks the server how it wants the login, over the network (step 1 of the flow, before any browser). */
export async function planLogin(
  server: Pick<McpServer, 'url'> & { id?: string },
  deps: McpDeps = DEFAULT_MCP_DEPS,
  opts: { force?: boolean } = {},
): Promise<LoginPlan> {
  if (!deps.oauth) return { kind: 'unsupported', reason: 'O login só funciona no app Android.' };
  const cfg = server.id ? await deps.oauth.loadClient(server.id) : null;
  // A client the person registered means they want the login: no 401 needed.
  const probed = await probeAuth(server.url, deps.oauth.fetch, { force: opts.force || cfg !== null });
  if (probed.kind !== 'oauth') return probed;
  const metadata = applyClient(probed.metadata, cfg);
  if (!metadata.client && !metadata.registrationEndpoint) return { kind: 'unsupported', reason: OAUTH_ERRORS.noClient };
  return { kind: 'oauth', metadata };
}

/** Saves (or, with an empty Client ID, removes) the pre-registered OAuth client of a server. */
export async function saveClientConfig(serverId: string, input: { clientId: string; clientSecret: string; scopes: string }, deps: McpDeps = DEFAULT_MCP_DEPS): Promise<void> {
  const clientId = input.clientId.trim();
  if (!clientId) return;
  const prev = await deps.oauth?.loadClient(serverId);
  const secret = input.clientSecret.trim();
  await deps.oauth?.saveClient(serverId, {
    clientId,
    clientSecret: secret || (prev?.clientId === clientId ? prev.clientSecret : null),
    scopes: input.scopes.split(/[\s,]+/).filter(Boolean),
  });
}

export type LoginResult = { ok: true; refreshError: string | null } | { ok: false; denied: boolean; message: string };

/**
 * The person agreed on the sheet: the browser sign-in, then the server is
 * marked as OAuth and its tools are read (the first list is the tap that
 * asked for it). A failed sign-in changes nothing.
 */
export async function loginServer(db: SQLiteDatabase, server: McpServer, metadata: OAuthMetadata, deps: McpDeps = DEFAULT_MCP_DEPS): Promise<LoginResult> {
  if (!deps.oauth) return { ok: false, denied: false, message: 'O login só funciona no app Android.' };
  const r = await signIn(server.id, metadata, deps.oauth);
  if (r.status !== 'ok') return { ok: false, denied: r.status === 'denied', message: r.message };
  await setServerAuth(db, server.id, 'oauth');
  await closeMcpSessions(server.id); // the old session, if any, still carries the old token
  return { ok: true, refreshError: await refreshServerTools(db, server.id, { deps }) };
}

/** Signs out: the OAuth record goes, the server and each tool's access stay. */
export async function logoutServer(db: SQLiteDatabase, serverId: string, deps: McpDeps = DEFAULT_MCP_DEPS): Promise<void> {
  await closeMcpSessions(serverId);
  await deps.oauth?.save(serverId, null);
  await setServerAuth(db, serverId, 'bearer');
}

/** What the server's screen shows about its OAuth login, or null for a server that doesn't use one. */
export type OAuthState = { scopes: string[]; signedInAt: number; needsLogin: boolean };

export async function oauthState(serverId: string, deps: McpDeps = DEFAULT_MCP_DEPS): Promise<OAuthState | null> {
  const rec: McpOAuthRecord | null = (await deps.oauth?.load(serverId)) ?? null;
  return rec ? { scopes: rec.scopes, signedInAt: rec.signedInAt, needsLogin: needsLogin(rec) } : null;
}
