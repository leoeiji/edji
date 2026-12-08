import type { SQLiteDatabase } from 'expo-sqlite';
import { openTestDb } from '@/testing/nodeSqlite';
import { applyMigrations } from '../../db';
import type { McpConnection } from '../client';
import type { McpDeps } from '../deps';
import { loginServer, logoutServer, oauthState, planLogin } from '../login';
import { LOGIN_EVENT, loginSurface } from '../loginSurface';
import type { McpOAuthDeps, McpOAuthRecord, OAuthMetadata } from '../oauth';
import { MCP_MIGRATIONS, MCP_SCHEMA_ID, addServer, getServer, listServerTools, setToolAccess, syncTools } from '../store';
import { closeMcpSessions, deleteServer, mcpTools, refreshServerTools } from '../tools';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('@ai-sdk/mcp', () => ({ createMCPClient: jest.fn() }));
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

const META: OAuthMetadata = {
  resource: 'https://mcp.linear.app/mcp',
  issuer: 'https://auth.linear.app',
  authorizationEndpoint: 'https://auth.linear.app/authorize',
  tokenEndpoint: 'https://auth.linear.app/token',
  registrationEndpoint: 'https://auth.linear.app/register',
  scopes: ['read'],
};

function setup(opts: { callError?: unknown; unauthorizedUntilSignedIn?: boolean } = {}) {
  const records = new Map<string, McpOAuthRecord>();
  const connects: (string | null)[] = [];
  const oauth: McpOAuthDeps = {
    fetch: (async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u === META.registrationEndpoint) return new Response(JSON.stringify({ client_id: 'c1' }), { status: 201 });
      if (u === META.tokenEndpoint) return new Response(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }), { status: 200 });
      return new Response('', { status: 404 });
    }) as typeof globalThis.fetch,
    load: async (id) => records.get(id) ?? null,
    save: async (id, r) => void (r ? records.set(id, r) : records.delete(id)),
    pkce: () => ({ verifier: 'V', challenge: 'C', state: 'S' }),
    listen: async () => 5000,
    awaitCallback: async () => ({ code: 'X', state: 'S' }),
    cancel: () => {},
    loadClient: async () => null,
    saveClient: async () => {},
    openUrl: async () => {},
    now: () => 1_000,
  };
  const connection: McpConnection = {
    listTools: async () => [{ name: 'issues', title: null, description: 'Lista issues', parameters: { type: 'object', properties: {} }, readOnly: true, destructive: null }],
    callTool: async () => {
      if (opts.callError) throw opts.callError;
      return { ok: true, reply: 'ok' };
    },
    close: async () => {},
  };
  const deps: McpDeps = {
    oauth,
    loadToken: async (id) => records.get(id)?.accessToken || null,
    saveToken: async () => {},
    connect: async (_s, token) => {
      connects.push(token);
      if (opts.unauthorizedUntilSignedIn && !token) throw Object.assign(new Error('HTTP 401'), { status: 401 });
      return connection;
    },
  };
  return { deps, records, connects };
}

let db: SQLiteDatabase;
beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, MCP_SCHEMA_ID, MCP_MIGRATIONS);
});
afterEach(() => closeMcpSessions());

const linear = () => addServer(db, { name: 'Linear', url: 'https://mcp.linear.app/mcp' });

describe('login on a server', () => {
  it('signs in, marks the server as OAuth and reads its tools with the new token', async () => {
    const { deps, connects } = setup({ unauthorizedUntilSignedIn: true });
    const s = await linear();
    expect((await getServer(db, s.id))?.auth).toBe('bearer');
    const r = await loginServer(db, s, META, deps);
    expect(r).toEqual({ ok: true, refreshError: null });
    expect((await getServer(db, s.id))?.auth).toBe('oauth');
    expect(connects).toEqual(['AT']);
    expect((await listServerTools(db, s.id)).map((t) => [t.name, t.access])).toEqual([['issues', 'off']]);
    expect(await oauthState(s.id, deps)).toMatchObject({ scopes: ['read'], needsLogin: false });
  });

  it('a refused login changes nothing', async () => {
    const { deps } = setup();
    deps.oauth!.awaitCallback = async () => ({ error: 'access_denied', state: 'S' });
    const s = await linear();
    expect(await loginServer(db, s, META, deps)).toMatchObject({ ok: false, denied: true });
    expect((await getServer(db, s.id))?.auth).toBe('bearer');
    expect(await oauthState(s.id, deps)).toBeNull();
  });

  it('signing out drops the record but keeps the server and each tool access', async () => {
    const { deps, records } = setup();
    const s = await linear();
    await loginServer(db, s, META, deps);
    await setToolAccess(db, s.id, 'issues', 'allow');
    await logoutServer(db, s.id, deps);
    expect(records.size).toBe(0);
    expect((await getServer(db, s.id))?.auth).toBe('bearer');
    expect((await listServerTools(db, s.id))[0].access).toBe('allow');
  });

  it('removing the server removes the OAuth record too', async () => {
    const { deps, records } = setup();
    const s = await linear();
    await loginServer(db, s, META, deps);
    await deleteServer(db, s.id, deps);
    expect(records.size).toBe(0);
  });

  it('planLogin asks the server through the OAuth fetch', async () => {
    const { deps } = setup();
    deps.oauth!.fetch = (async () => new Response('{}', { status: 200 })) as typeof globalThis.fetch;
    expect(await planLogin({ url: 'https://mcp.linear.app/mcp' }, deps)).toEqual({ kind: 'open' });
  });
});

describe('a call that needs a login', () => {
  const asTool = async (deps: McpDeps) => {
    const s = await linear();
    await syncTools(db, s.id, [{ name: 'issues', title: null, description: 'Lista', parameters: { type: 'object', properties: {} }, readOnly: true, destructive: null }]);
    await setToolAccess(db, s.id, 'issues', 'allow');
    const [t] = await mcpTools(db, { approvals: true, deps });
    return { s, t };
  };

  it('answers 401 with the login card and a reply that tells the model to stop', async () => {
    const { deps } = setup({ callError: Object.assign(new Error('HTTP 401'), { status: 401 }) });
    const { s, t } = await asTool(deps);
    const r = await t.execute({}, undefined as never);
    expect(r.ok).toBe(false);
    expect(r.reply).toContain('Mostrei um botão');
    const button = r.surface?.components.find((c) => c.component === 'Button');
    expect(button).toMatchObject({ action: { event: { name: LOGIN_EVENT, context: { server: s.id } } } });
  });

  it('says the login expired when the server already used OAuth', async () => {
    const { deps } = setup({ callError: Object.assign(new Error('HTTP 401'), { status: 401 }) });
    const { s } = await asTool(deps);
    await loginServer(db, (await getServer(db, s.id))!, META, deps);
    await closeMcpSessions();
    const [t] = await mcpTools(db, { approvals: true, deps }); // read again: the server is OAuth now
    const r = await t.execute({}, undefined as never);
    expect(r.reply).toContain('expirou');
  });

  it('keeps the token message for a bearer server that has a token', async () => {
    const { deps } = setup({ callError: Object.assign(new Error('HTTP 401'), { status: 401 }) });
    deps.loadToken = async () => 'ghp_x';
    const { t } = await asTool(deps);
    const r = await t.execute({}, undefined as never);
    expect(r.surface).toBeUndefined();
    expect(r.reply).toContain('token');
  });

  it('refresh says the login expired for an OAuth server', async () => {
    const { deps } = setup({ unauthorizedUntilSignedIn: true });
    const s = await linear();
    await loginServer(db, s, META, deps);
    await closeMcpSessions();
    deps.loadToken = async () => null;
    expect(await refreshServerTools(db, s.id, { deps })).toBe('O login do Linear expirou. Entre de novo.');
  });
});

it('loginSurface is a valid screen with one button', () => {
  const surface = loginSurface({ id: 'linear', name: 'Linear' }, false);
  expect(surface.components.filter((c) => c.component === 'Button')).toHaveLength(1);
});
