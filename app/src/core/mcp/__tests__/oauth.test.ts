import {
  GOOGLE_DEFAULT_SCOPES,
  OAUTH_ERRORS,
  applyClient,
  normalizeGoogleScope,
  authServerCandidates,
  authorizeUrl,
  canonicalResource,
  needsLogin,
  oauthAccessToken,
  parseChallenge,
  probeAuth,
  resourceMetadataCandidates,
  scopeKind,
  signIn,
  type McpOAuthDeps,
  type McpOAuthRecord,
  type OAuthMetadata,
} from '../oauth';

const MCP = 'https://mcp.linear.app/mcp';
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

type Routes = Record<string, (req: { url: string; init?: RequestInit }) => Response | Promise<Response>>;
function fakeFetch(routes: Routes) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const h = routes[url];
    if (!h) return new Response('nope', { status: 404 });
    return h({ url, init });
  }) as typeof globalThis.fetch;
  return { fn, calls };
}

const AS = {
  issuer: 'https://auth.linear.app',
  authorization_endpoint: 'https://auth.linear.app/authorize',
  token_endpoint: 'https://auth.linear.app/token',
  registration_endpoint: 'https://auth.linear.app/register',
  code_challenge_methods_supported: ['S256'],
};
const discoveryRoutes = (over: Partial<typeof AS> = {}): Routes => ({
  [MCP]: () => new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="https://mcp.linear.app/.well-known/oauth-protected-resource/mcp", scope="read write"' } }),
  'https://mcp.linear.app/.well-known/oauth-protected-resource/mcp': () => json({ resource: MCP, authorization_servers: ['https://auth.linear.app'], scopes_supported: ['read', 'write', 'admin'] }),
  'https://auth.linear.app/.well-known/oauth-authorization-server': () => json({ ...AS, ...over }),
});

describe('parseChallenge', () => {
  it('reads resource_metadata and scope', () => {
    expect(parseChallenge('Bearer realm="x", resource_metadata="https://a.b/.well-known/oauth-protected-resource", scope="read write"')).toEqual({
      resourceMetadata: 'https://a.b/.well-known/oauth-protected-resource',
      scope: 'read write',
    });
  });
  it('is empty without the header', () => {
    expect(parseChallenge(null)).toEqual({ resourceMetadata: null, scope: null });
    expect(parseChallenge('Bearer')).toEqual({ resourceMetadata: null, scope: null });
  });
});

describe('well-known URLs', () => {
  it('tries the resource path first, then the root', () => {
    expect(resourceMetadataCandidates('https://x.com/mcp/v1')).toEqual([
      'https://x.com/.well-known/oauth-protected-resource/mcp/v1',
      'https://x.com/.well-known/oauth-protected-resource',
    ]);
    expect(resourceMetadataCandidates('https://x.com/')).toEqual(['https://x.com/.well-known/oauth-protected-resource']);
  });
  it('inserts the well-known part before the issuer path, then OpenID', () => {
    expect(authServerCandidates('https://auth.x.com/tenant1')).toEqual([
      'https://auth.x.com/.well-known/oauth-authorization-server/tenant1',
      'https://auth.x.com/.well-known/openid-configuration/tenant1',
      'https://auth.x.com/tenant1/.well-known/openid-configuration',
    ]);
    expect(authServerCandidates('https://auth.x.com')).toEqual([
      'https://auth.x.com/.well-known/oauth-authorization-server',
      'https://auth.x.com/.well-known/openid-configuration',
    ]);
  });
  it('canonicalizes the resource', () => {
    expect(canonicalResource('https://mcp.x.com/mcp/#frag')).toBe('https://mcp.x.com/mcp');
    expect(canonicalResource('https://mcp.x.com/')).toBe('https://mcp.x.com');
  });
});

describe('probeAuth', () => {
  it('finds the endpoints through the 401, and asks for the scopes of the challenge', async () => {
    const { fn } = fakeFetch(discoveryRoutes());
    const r = await probeAuth(MCP, fn);
    expect(r).toEqual({
      kind: 'oauth',
      metadata: {
        resource: MCP,
        issuer: 'https://auth.linear.app',
        authorizationEndpoint: AS.authorization_endpoint,
        tokenEndpoint: AS.token_endpoint,
        registrationEndpoint: AS.registration_endpoint,
        scopes: ['read', 'write'],
      },
    });
  });

  it('says open when the server does not answer 401', async () => {
    const { fn } = fakeFetch({ [MCP]: () => json({ jsonrpc: '2.0', id: 1, result: {} }) });
    expect(await probeAuth(MCP, fn)).toEqual({ kind: 'open' });
  });

  it('refuses a server without PKCE S256', async () => {
    const { fn } = fakeFetch(discoveryRoutes({ code_challenge_methods_supported: ['plain'] } as never));
    expect(await probeAuth(MCP, fn)).toEqual({ kind: 'unsupported', reason: OAUTH_ERRORS.noPkce });
  });

  it('refuses endpoints that are not https', async () => {
    const { fn } = fakeFetch(discoveryRoutes({ token_endpoint: 'http://auth.linear.app/token' }));
    expect(await probeAuth(MCP, fn)).toEqual({ kind: 'unsupported', reason: OAUTH_ERRORS.badEndpoint });
  });

  it('falls back to the server itself as authorization server (older spec)', async () => {
    const { fn } = fakeFetch({
      [MCP]: () => new Response('', { status: 401 }),
      'https://mcp.linear.app/.well-known/oauth-authorization-server': () => json({ ...AS, issuer: 'https://mcp.linear.app' }),
    });
    const r = await probeAuth(MCP, fn);
    expect(r.kind).toBe('oauth');
  });

  it('reports a server that gives no metadata at all', async () => {
    const { fn } = fakeFetch({ [MCP]: () => new Response('', { status: 401 }) });
    expect(await probeAuth(MCP, fn)).toEqual({ kind: 'unsupported', reason: OAUTH_ERRORS.noOauth });
  });

  it('reports a server that cannot be reached', async () => {
    const fn = (async () => {
      throw new Error('offline');
    }) as unknown as typeof globalThis.fetch;
    expect(await probeAuth(MCP, fn)).toEqual({ kind: 'unsupported', reason: OAUTH_ERRORS.unreachable });
  });
});

describe('authorizeUrl', () => {
  it('carries PKCE S256, state, resource and scope', () => {
    const u = new URL(authorizeUrl({ endpoint: AS.authorization_endpoint, clientId: 'c1', redirect: 'http://127.0.0.1:1455/auth/callback', challenge: 'CH', state: 'ST', resource: MCP, scopes: ['read', 'write'] }));
    expect(u.origin + u.pathname).toBe(AS.authorization_endpoint);
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'c1',
      redirect_uri: 'http://127.0.0.1:1455/auth/callback',
      code_challenge: 'CH',
      code_challenge_method: 'S256',
      state: 'ST',
      resource: MCP,
      scope: 'read write',
    });
  });
});

function makeDeps(routes: Routes, over: Partial<McpOAuthDeps> = {}) {
  const store = new Map<string, McpOAuthRecord>();
  const opened: string[] = [];
  const { fn, calls } = fakeFetch(routes);
  const deps: McpOAuthDeps = {
    fetch: fn,
    load: async (id) => store.get(id) ?? null,
    save: async (id, r) => void (r ? store.set(id, r) : store.delete(id)),
    pkce: () => ({ verifier: 'VER', challenge: 'CH', state: 'ST' }),
    listen: async () => 51734,
    awaitCallback: async () => ({ code: 'CODE', state: 'ST' }),
    cancel: jest.fn(),
    loadClient: async () => null,
    saveClient: async () => {},
    openUrl: async (u) => void opened.push(u),
    now: () => 1_000_000,
    ...over,
  };
  return { deps, store, opened, calls };
}

const META: OAuthMetadata = {
  resource: MCP,
  issuer: AS.issuer,
  authorizationEndpoint: AS.authorization_endpoint,
  tokenEndpoint: AS.token_endpoint,
  registrationEndpoint: AS.registration_endpoint,
  scopes: ['read'],
};
const TOKEN_ROUTES: Routes = {
  [AS.registration_endpoint]: () => json({ client_id: 'client-1' }, 201),
  [AS.token_endpoint]: () => json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, scope: 'read' }),
};

describe('signIn', () => {
  it('registers, opens the browser, exchanges the code and saves', async () => {
    const { deps, store, opened, calls } = makeDeps(TOKEN_ROUTES);
    const r = await signIn('linear', META, deps);
    expect(r.status).toBe('ok');
    const reg = JSON.parse(String(calls.find((c) => c.url === AS.registration_endpoint)!.init!.body));
    expect(reg).toMatchObject({ client_name: 'Edji', redirect_uris: ['http://127.0.0.1:51734/auth/callback'], token_endpoint_auth_method: 'none' });
    expect(new URL(opened[0]).searchParams.get('client_id')).toBe('client-1');
    const tokenBody = new URLSearchParams(String(calls.find((c) => c.url === AS.token_endpoint)!.init!.body));
    expect(Object.fromEntries(tokenBody)).toMatchObject({ grant_type: 'authorization_code', code: 'CODE', code_verifier: 'VER', client_id: 'client-1', resource: MCP });
    expect(store.get('linear')).toMatchObject({ accessToken: 'AT', refreshToken: 'RT', expiresAt: 1_000_000 + 3_600_000, clientId: 'client-1', scopes: ['read'] });
  });

  it('reuses the registered client for the same redirect', async () => {
    const { deps, store, calls } = makeDeps(TOKEN_ROUTES);
    await signIn('linear', META, deps);
    await signIn('linear', META, deps);
    expect(calls.filter((c) => c.url === AS.registration_endpoint)).toHaveLength(1);
    expect(store.get('linear')?.clientId).toBe('client-1');
  });

  it('registers again when the port changes', async () => {
    const { deps, calls } = makeDeps(TOKEN_ROUTES);
    await signIn('linear', META, deps);
    deps.listen = async () => 51735;
    await signIn('linear', META, deps);
    expect(calls.filter((c) => c.url === AS.registration_endpoint)).toHaveLength(2);
  });

  it('fails without a registration endpoint', async () => {
    const { deps } = makeDeps(TOKEN_ROUTES);
    const r = await signIn('linear', { ...META, registrationEndpoint: null }, deps);
    expect(r).toEqual({ status: 'failed', message: OAUTH_ERRORS.noRegistration });
  });

  it('rejects a callback with another state, without exchanging the code', async () => {
    const { deps, calls } = makeDeps(TOKEN_ROUTES, { awaitCallback: async () => ({ code: 'CODE', state: 'EVIL' }) });
    const r = await signIn('linear', META, deps);
    expect(r).toEqual({ status: 'failed', message: OAUTH_ERRORS.mismatch });
    expect(calls.some((c) => c.url === AS.token_endpoint)).toBe(false);
  });

  it('reports a denied login', async () => {
    const { deps } = makeDeps(TOKEN_ROUTES, { awaitCallback: async () => ({ error: 'access_denied', state: 'ST' }) });
    expect(await signIn('linear', META, deps)).toEqual({ status: 'denied', message: OAUTH_ERRORS.denied });
  });

  it('never throws: a failing token endpoint is a failed result and the listener closes', async () => {
    const { deps } = makeDeps({ ...TOKEN_ROUTES, [AS.token_endpoint]: () => json({ error: 'invalid_request' }, 400) });
    const r = await signIn('linear', META, deps);
    expect(r.status).toBe('failed');
    expect(deps.cancel).toHaveBeenCalled();
  });
});

describe('oauthAccessToken', () => {
  const rec = (over: Partial<McpOAuthRecord> = {}): McpOAuthRecord => ({
    issuer: AS.issuer,
    clientId: 'client-1',
    clientSecret: null,
    redirectUri: 'http://127.0.0.1:51734/auth/callback',
    tokenEndpoint: AS.token_endpoint,
    resource: MCP,
    scopes: ['read'],
    accessToken: 'AT',
    refreshToken: 'RT',
    expiresAt: 1_000_000 + 3_600_000,
    signedInAt: 1,
    ...over,
  });

  it('is null without a record', async () => {
    const { deps } = makeDeps({});
    expect(await oauthAccessToken('linear', deps)).toBeNull();
  });

  it('returns a token that is still good, without the network', async () => {
    const { deps, store, calls } = makeDeps({});
    store.set('linear', rec());
    expect(await oauthAccessToken('linear', deps)).toBe('AT');
    expect(calls).toHaveLength(0);
  });

  it('refreshes near the expiry and keeps the old refresh token when the server sends none', async () => {
    const { deps, store, calls } = makeDeps({ [AS.token_endpoint]: () => json({ access_token: 'AT2', expires_in: 3600 }) });
    store.set('linear', rec({ expiresAt: 1_000_000 + 30_000 }));
    expect(await oauthAccessToken('linear', deps)).toBe('AT2');
    expect(Object.fromEntries(new URLSearchParams(String(calls[0].init!.body)))).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'RT', client_id: 'client-1', resource: MCP });
    expect(store.get('linear')).toMatchObject({ accessToken: 'AT2', refreshToken: 'RT' });
  });

  it('runs one refresh at a time', async () => {
    const { deps, store, calls } = makeDeps({ [AS.token_endpoint]: () => json({ access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }) });
    store.set('linear', rec({ expiresAt: 0 }));
    const [a, b] = await Promise.all([oauthAccessToken('linear', deps), oauthAccessToken('linear', deps)]);
    expect([a, b]).toEqual(['AT2', 'AT2']);
    expect(calls).toHaveLength(1);
  });

  it('a dead refresh token keeps the client and asks for a new login', async () => {
    const { deps, store } = makeDeps({ [AS.token_endpoint]: () => json({ error: 'invalid_grant' }, 400) });
    store.set('linear', rec({ expiresAt: 0 }));
    expect(await oauthAccessToken('linear', deps)).toBeNull();
    expect(needsLogin(store.get('linear')!)).toBe(true);
    expect(store.get('linear')?.clientId).toBe('client-1');
  });

  it('an expired token with no refresh token needs a login', async () => {
    const { deps, store } = makeDeps({});
    store.set('linear', rec({ expiresAt: 0, refreshToken: null }));
    expect(await oauthAccessToken('linear', deps)).toBeNull();
    expect(needsLogin(store.get('linear')!)).toBe(true);
  });

  it('other refresh errors surface and keep the record', async () => {
    const { deps, store } = makeDeps({ [AS.token_endpoint]: () => json({ error: 'server_error' }, 500) });
    store.set('linear', rec({ expiresAt: 0 }));
    await expect(oauthAccessToken('linear', deps)).rejects.toThrow();
    expect(store.get('linear')?.accessToken).toBe('AT');
  });
});

describe('scopeKind', () => {
  it.each([
    ['read', 'read'],
    ['issues:write', 'write'],
    ['admin', 'write'],
    ['repo', 'other'],
    ['openid', 'read'],
  ])('%s is %s', (scope, kind) => expect(scopeKind(scope)).toBe(kind));
});

describe('Gmail-style server (no 401, no registration, own client)', () => {
  const GMCP = 'https://gmailmcp.googleapis.com/mcp/v1';
  const GAS = {
    issuer: 'https://accounts.google.com',
    authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    token_endpoint: 'https://oauth2.googleapis.com/token',
    code_challenge_methods_supported: ['plain', 'S256'],
  };
  const routes: Routes = {
    [GMCP]: () => json({ jsonrpc: '2.0', id: 1, result: {} }),
    'https://gmailmcp.googleapis.com/.well-known/oauth-protected-resource/mcp/v1': () =>
      json({ resource: GMCP, authorization_servers: ['https://accounts.google.com/'], scopes_supported: ['https://mail.google.com/', 'https://www.googleapis.com/auth/gmail.readonly'] }),
    'https://accounts.google.com/.well-known/oauth-authorization-server': () => json(GAS),
    [GAS.token_endpoint]: () => json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3599 }),
  };

  it('stays "open" without force and discovers with force', async () => {
    const { fn } = fakeFetch(routes);
    expect(await probeAuth(GMCP, fn)).toEqual({ kind: 'open' });
    const r = await probeAuth(GMCP, fn, { force: true });
    expect(r.kind).toBe('oauth');
  });

  it('with force, a server with no metadata says it does not publish a login', async () => {
    const { fn } = fakeFetch({ [GMCP]: () => json({ result: {} }) });
    expect(await probeAuth(GMCP, fn, { force: true })).toEqual({ kind: 'unsupported', reason: OAUTH_ERRORS.noDiscovery });
  });

  it('never asks for every scope the metadata lists: Google gets the three of the doc, or the person\'s', () => {
    const meta: OAuthMetadata = { ...META, issuer: 'https://accounts.google.com', scopes: ['https://mail.google.com/'] };
    expect(applyClient(meta, null).scopes).toEqual(GOOGLE_DEFAULT_SCOPES);
    expect(applyClient(meta, { clientId: 'x', clientSecret: null, scopes: ['https://x.test/a'] }).scopes).toEqual(['https://x.test/a']);
    expect(applyClient({ ...META }, null).scopes).toEqual(['read']);
  });

  it('completes short Google scopes typed by hand, and leaves full ones and other servers alone', () => {
    const meta: OAuthMetadata = { ...META, issuer: 'https://accounts.google.com' };
    const full = 'https://www.googleapis.com/auth/gmail.modify';
    expect(normalizeGoogleScope('gmail.modify')).toBe(full);
    expect(normalizeGoogleScope(full)).toBe(full);
    expect(normalizeGoogleScope('openid')).toBe('openid');
    expect(applyClient(meta, { clientId: 'x', clientSecret: null, scopes: ['gmail.readonly', full] }).scopes).toEqual(['https://www.googleapis.com/auth/gmail.readonly', full]);
    expect(applyClient(META, { clientId: 'x', clientSecret: null, scopes: ['read'] }).scopes).toEqual(['read']);
  });

  it('signs in with the own client: no registration, secret in the exchange, offline access, no resource', async () => {
    const { deps, store, opened, calls } = makeDeps(routes);
    const meta = applyClient(
      { resource: GMCP, issuer: GAS.issuer, authorizationEndpoint: GAS.authorization_endpoint, tokenEndpoint: GAS.token_endpoint, registrationEndpoint: null, scopes: [] },
      { clientId: 'my.apps.googleusercontent.com', clientSecret: 'S3', scopes: [] },
    );
    const r = await signIn('gmail', meta, deps);
    expect(r.status).toBe('ok');
    const u = new URL(opened[0]);
    expect(u.searchParams.get('client_id')).toBe('my.apps.googleusercontent.com');
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('prompt')).toBe('consent');
    expect(u.searchParams.has('resource')).toBe(false);
    expect(u.searchParams.get('scope')).toBe(GOOGLE_DEFAULT_SCOPES.join(' '));
    const body = Object.fromEntries(new URLSearchParams(String(calls.find((c) => c.url === GAS.token_endpoint)!.init!.body)));
    expect(body).toMatchObject({ client_id: 'my.apps.googleusercontent.com', client_secret: 'S3', code_verifier: 'VER' });
    expect(body.resource).toBeUndefined();
    expect(store.get('gmail')).toMatchObject({ accessToken: 'AT', refreshToken: 'RT', clientSecret: 'S3' });
  });
});
