/**
 * OAuth for remote MCP servers (ADR 0038), following the MCP authorization
 * spec: a request without token answers 401 and points at the protected
 * resource metadata (RFC 9728); that names the authorization server, whose
 * metadata (RFC 8414 or OpenID discovery) gives the endpoints; the Edji
 * registers itself there (dynamic client registration, RFC 7591), sends the
 * person to the browser with PKCE S256 and the `resource` parameter (RFC
 * 8707), takes the code on a loopback listener on the phone (the same native
 * listener as the ChatGPT sign-in, ADR 0022) and exchanges it. Pure or with
 * its I/O injected as [McpOAuthDeps], so the flow is tested without a phone.
 */

const CLIENT_NAME = 'Edji';
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
/** Refresh this long before the access token expires. */
const REFRESH_MARGIN_MS = 60_000;
const CALLBACK_PATH = '/auth/callback';

/** What is kept per server in the secure store, never in `edji.db`. */
export type McpOAuthRecord = {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  /** The redirect URI the client was registered with: a new port means a new registration. */
  redirectUri: string;
  tokenEndpoint: string;
  /** The canonical MCP server URL the tokens are for (`resource`). */
  resource: string;
  scopes: string[];
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms; null when the server didn't say. */
  expiresAt: number | null;
  /** Epoch ms of the last sign-in, shown on the server's screen. */
  signedInAt: number;
};

export type McpOAuthDeps = {
  fetch: typeof globalThis.fetch;
  load(serverId: string): Promise<McpOAuthRecord | null>;
  save(serverId: string, record: McpOAuthRecord | null): Promise<void>;
  /** Native: PKCE pair and state. */
  pkce(): { verifier: string; challenge: string; state: string };
  /** Native: binds 127.0.0.1 and returns the port. */
  listen(): Promise<number>;
  awaitCallback(timeoutMs: number): Promise<Record<string, string>>;
  cancel(): void;
  /** The client the person pre-registered for this server (Client ID/secret/scopes in Editar), or null. */
  loadClient(serverId: string): Promise<McpClientConfig | null>;
  saveClient(serverId: string, config: McpClientConfig | null): Promise<void>;
  openUrl(url: string): Promise<void>;
  now(): number;
};

/** A client the person registered by hand (Google Cloud, for one): stored in the secure store. */
export type McpClientConfig = { clientId: string; clientSecret: string | null; scopes: string[] };

export type OAuthMetadata = {
  /** Canonical server URL, sent as `resource`. */
  resource: string;
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  /** Scopes to ask for: the server's challenge first, else what it supports. Empty = ask for none. */
  scopes: string[];
  /** Pre-registered client: used instead of dynamic registration. */
  client?: { clientId: string; clientSecret: string | null };
};

export type ProbeResult =
  | { kind: 'open' }
  | { kind: 'oauth'; metadata: OAuthMetadata }
  | { kind: 'unsupported'; reason: string };

export const OAUTH_ERRORS = {
  unreachable: 'Não consegui falar com o servidor. Confira o endereço e a conexão.',
  noOauth: 'O servidor pede login, mas não diz como entrar (sem metadados OAuth). Use um token.',
  noPkce: 'O servidor de login não aceita PKCE S256, que o Edji exige.',
  noRegistration: 'O servidor de login não deixa o Edji se registrar sozinho. Use um token.',
  noClient: 'Esse servidor não deixa o Edji se registrar sozinho. Em Editar, informe o Client ID (e o secret) de um cliente OAuth seu e entre de novo.',
  noDiscovery: 'O servidor não diz como entrar com login. Use um token.',
  badEndpoint: 'O servidor de login mandou um endereço que não é https.',
  denied: 'O login foi recusado.',
  mismatch: 'O retorno do login não confere. Tente de novo.',
  noCode: 'O login voltou sem código.',
  expired: 'O login expirou. Entre de novo.',
} as const;

/** Thrown by the token calls; `invalid_grant` means the refresh token is dead. */
export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message?: string,
  ) {
    super(message ?? `oauth: ${code}`);
  }
}

// WWW-Authenticate

export type BearerChallenge = { resourceMetadata: string | null; scope: string | null };

/** `Bearer resource_metadata="…", scope="a b"` → the two parameters the MCP spec uses. */
export function parseChallenge(header: string | null | undefined): BearerChallenge {
  const out: BearerChallenge = { resourceMetadata: null, scope: null };
  if (!header) return out;
  const param = (name: string) => {
    const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^\\s,]+))`, 'i').exec(header);
    return m ? (m[1] ?? m[2] ?? null) : null;
  };
  out.resourceMetadata = param('resource_metadata');
  out.scope = param('scope');
  return out;
}

// Discovery

const isHttps = (url: unknown): url is string => {
  if (typeof url !== 'string') return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};

async function getJson(fetchFn: typeof globalThis.fetch, url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The MCP URL without fragment and trailing slash on the path: what `resource` carries. */
export function canonicalResource(url: string): string {
  const u = new URL(url);
  u.hash = '';
  const path = u.pathname.replace(/\/+$/, '');
  return `${u.origin}${path}${u.search}`;
}

/** Protected resource metadata URLs to try when the 401 gave none (RFC 9728 §3.1): with the path, then at the root. */
export function resourceMetadataCandidates(url: string): string[] {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, '');
  const root = `${u.origin}/.well-known/oauth-protected-resource`;
  return path ? [`${root}${path}`, root] : [root];
}

/** Authorization server metadata URLs, in the order the MCP spec gives (RFC 8414 insertion, then OpenID). */
export function authServerCandidates(issuer: string): string[] {
  const u = new URL(issuer);
  const path = u.pathname.replace(/\/+$/, '');
  if (!path) return [`${u.origin}/.well-known/oauth-authorization-server`, `${u.origin}/.well-known/openid-configuration`];
  return [
    `${u.origin}/.well-known/oauth-authorization-server${path}`,
    `${u.origin}/.well-known/openid-configuration${path}`,
    `${u.origin}${path}/.well-known/openid-configuration`,
  ];
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * Asks the server whether it wants a login. Sends a bare `initialize` without
 * token: anything but 401 means no OAuth is needed (open, or the person's own
 * token will do). A 401 starts the discovery.
 */
export async function probeAuth(url: string, fetchFn: typeof globalThis.fetch, opts: { force?: boolean } = {}): Promise<ProbeResult> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'edji', version: '1' } },
      }),
    });
  } catch {
    return { kind: 'unsupported', reason: OAUTH_ERRORS.unreachable };
  }
  const unauthorized = res.status === 401;
  // Without a 401 the server may still do OAuth (Google's lists tools without a token): `force`, from the
  // person tapping "Entrar com login", goes on to the metadata anyway.
  if (!unauthorized && !opts.force) return { kind: 'open' };
  const challenge = parseChallenge(res.headers.get('www-authenticate'));
  const found = await discover(url, challenge, fetchFn);
  if ('reason' in found) return { kind: 'unsupported', reason: unauthorized ? found.reason : OAUTH_ERRORS.noDiscovery };
  return { kind: 'oauth', metadata: found };
}

/** Protected resource → authorization server → endpoints. */
export async function discover(url: string, challenge: BearerChallenge, fetchFn: typeof globalThis.fetch): Promise<OAuthMetadata | { reason: string }> {
  const resource = canonicalResource(url);
  const urls = [...(challenge.resourceMetadata ? [challenge.resourceMetadata] : []), ...resourceMetadataCandidates(url)];
  let prm: Record<string, unknown> | null = null;
  for (const u of urls) {
    if (!isHttps(u)) continue;
    prm = await getJson(fetchFn, u);
    if (prm) break;
  }
  // Older servers (spec 2025-03) are their own authorization server.
  const issuer = strings(prm?.authorization_servers)[0] ?? new URL(url).origin;
  if (!isHttps(issuer)) return { reason: OAUTH_ERRORS.badEndpoint };
  let as: Record<string, unknown> | null = null;
  for (const u of authServerCandidates(issuer)) {
    as = await getJson(fetchFn, u);
    if (as) break;
  }
  if (!as) return { reason: OAUTH_ERRORS.noOauth };
  const authorizationEndpoint = as.authorization_endpoint;
  const tokenEndpoint = as.token_endpoint;
  const registrationEndpoint = as.registration_endpoint ?? null;
  if (!isHttps(authorizationEndpoint) || !isHttps(tokenEndpoint) || (registrationEndpoint !== null && !isHttps(registrationEndpoint))) {
    return { reason: OAUTH_ERRORS.badEndpoint };
  }
  // The spec says to refuse a server that doesn't advertise PKCE S256.
  if (!strings(as.code_challenge_methods_supported).includes('S256')) return { reason: OAUTH_ERRORS.noPkce };
  const scopes = challenge.scope ? challenge.scope.split(/\s+/).filter(Boolean) : strings(prm?.scopes_supported);
  return {
    resource,
    issuer: typeof as.issuer === 'string' ? as.issuer : issuer,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    scopes,
  };
}

// Google

/** Google's authorization server: no dynamic registration, no `resource`, refresh tokens only with `access_type=offline`. */
export function isGoogleIssuer(issuer: string): boolean {
  try {
    const h = new URL(issuer).hostname;
    return h === 'accounts.google.com' || h.endsWith('.googleapis.com');
  } catch {
    return false;
  }
}

/**
 * What Gmail's metadata lists is every Gmail scope (up to full `mail.google.com`),
 * so the Edji never asks for "all": these three are what the Gmail MCP doc names.
 */
export const GOOGLE_DEFAULT_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.compose',
];

/** Google wants the full URL: `gmail.modify` → `https://www.googleapis.com/auth/gmail.modify`. OpenID names and URLs stay. */
export function normalizeGoogleScope(scope: string): string {
  if (scope.includes('://') || ['openid', 'email', 'profile'].includes(scope)) return scope;
  return `https://www.googleapis.com/auth/${scope.replace(/^auth\//, '')}`;
}

/** Puts the person's client and scopes into the discovered metadata (before the consent sheet). */
export function applyClient(meta: OAuthMetadata, cfg: McpClientConfig | null): OAuthMetadata {
  let scopes = meta.scopes;
  if (cfg?.scopes.length) scopes = isGoogleIssuer(meta.issuer) ? cfg.scopes.map(normalizeGoogleScope) : cfg.scopes;
  else if (isGoogleIssuer(meta.issuer)) scopes = GOOGLE_DEFAULT_SCOPES;
  return { ...meta, scopes, ...(cfg?.clientId ? { client: { clientId: cfg.clientId, clientSecret: cfg.clientSecret } } : {}) };
}

/** Extra authorization parameters some servers need. */
function extraAuthParams(issuer: string): Record<string, string> {
  return isGoogleIssuer(issuer) ? { access_type: 'offline', prompt: 'consent' } : {};
}

const resourceParam = (issuer: string, resource: string): Record<string, string> => (isGoogleIssuer(issuer) ? {} : { resource });

// Registration and sign-in

export function redirectUri(port: number): string {
  return `http://127.0.0.1:${port}${CALLBACK_PATH}`;
}

const form = (body: Record<string, string>) =>
  Object.entries(body)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

/** Dynamic client registration (RFC 7591): a public client, `none` as the token auth. */
export async function registerClient(
  fetchFn: typeof globalThis.fetch,
  endpoint: string,
  redirect: string,
  scopes: string[],
): Promise<{ clientId: string; clientSecret: string | null }> {
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(scopes.length ? { scope: scopes.join(' ') } : {}),
    }),
  });
  if (!res.ok) throw new OAuthError(`register_${res.status}`, 'O servidor recusou o registro do Edji.');
  const body = (await res.json()) as { client_id?: unknown; client_secret?: unknown };
  if (typeof body.client_id !== 'string' || !body.client_id) throw new OAuthError('register_no_id', 'O registro do Edji voltou sem identificador.');
  return { clientId: body.client_id, clientSecret: typeof body.client_secret === 'string' && body.client_secret ? body.client_secret : null };
}

export function authorizeUrl(p: { endpoint: string; clientId: string; redirect: string; challenge: string; state: string; resource: string | null; scopes: string[]; extra?: Record<string, string> }): string {
  const q: Record<string, string> = {
    response_type: 'code',
    client_id: p.clientId,
    redirect_uri: p.redirect,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    state: p.state,
    ...(p.resource ? { resource: p.resource } : {}),
    ...p.extra,
  };
  if (p.scopes.length) q.scope = p.scopes.join(' ');
  const sep = p.endpoint.includes('?') ? '&' : '?';
  return `${p.endpoint}${sep}${form(q)}`;
}

type TokenResponse = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown; token_type?: unknown };

async function postToken(fetchFn: typeof globalThis.fetch, endpoint: string, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // A non-JSON body is reported by status below.
  }
  if (!res.ok) throw new OAuthError(typeof json.error === 'string' ? json.error : `${res.status}`);
  if (typeof json.access_token !== 'string' || !json.access_token) throw new OAuthError('no_access_token', 'O servidor de login não devolveu o acesso.');
  return json as TokenResponse;
}

function toRecord(r: TokenResponse, base: Omit<McpOAuthRecord, 'accessToken' | 'refreshToken' | 'expiresAt' | 'scopes' | 'signedInAt'>, now: number, prev: McpOAuthRecord | null, scopes: string[]): McpOAuthRecord {
  return {
    ...base,
    accessToken: r.access_token as string,
    refreshToken: typeof r.refresh_token === 'string' ? r.refresh_token : (prev?.refreshToken ?? null),
    expiresAt: typeof r.expires_in === 'number' ? now + r.expires_in * 1000 : null,
    scopes: typeof r.scope === 'string' ? r.scope.split(/\s+/).filter(Boolean) : scopes,
    signedInAt: prev?.signedInAt ?? now,
  };
}

export type McpSignInResult = { status: 'ok'; record: McpOAuthRecord } | { status: 'denied' | 'failed'; message: string };

/**
 * The whole sign-in for [meta] (from [probeAuth]): listener first, then the
 * registration for that redirect, the browser, the callback and the code
 * exchange. Never throws. A client already registered for the same redirect
 * is reused; a new port registers again.
 */
export async function signIn(serverId: string, meta: OAuthMetadata, deps: McpOAuthDeps): Promise<McpSignInResult> {
  const p = deps.pkce();
  try {
    const prev = await deps.load(serverId);
    const port = await deps.listen();
    const callback = deps.awaitCallback(SIGN_IN_TIMEOUT_MS);
    const redirect = redirectUri(port);
    let client: { clientId: string; clientSecret: string | null };
    if (meta.client) client = meta.client;
    else if (prev && prev.redirectUri === redirect && prev.issuer === meta.issuer) client = { clientId: prev.clientId, clientSecret: prev.clientSecret };
    else {
      if (!meta.registrationEndpoint) {
        deps.cancel();
        return { status: 'failed', message: OAUTH_ERRORS.noRegistration };
      }
      client = await registerClient(deps.fetch, meta.registrationEndpoint, redirect, meta.scopes);
    }
    await deps.openUrl(
      authorizeUrl({ endpoint: meta.authorizationEndpoint, clientId: client.clientId, redirect, challenge: p.challenge, state: p.state, scopes: meta.scopes, resource: resourceParam(meta.issuer, meta.resource).resource ?? null, extra: extraAuthParams(meta.issuer) }),
    );
    const params = await callback;
    if (params.state !== p.state) return { status: 'failed', message: OAUTH_ERRORS.mismatch };
    if (params.error === 'access_denied') return { status: 'denied', message: OAUTH_ERRORS.denied };
    if (params.error) return { status: 'failed', message: `O login falhou (${params.error}).` };
    if (!params.code) return { status: 'failed', message: OAUTH_ERRORS.noCode };
    const token = await postToken(deps.fetch, meta.tokenEndpoint, {
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: redirect,
      code_verifier: p.verifier,
      client_id: client.clientId,
      ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
      ...resourceParam(meta.issuer, meta.resource),
    });
    const now = deps.now();
    const record = toRecord(token, { issuer: meta.issuer, clientId: client.clientId, clientSecret: client.clientSecret, redirectUri: redirect, tokenEndpoint: meta.tokenEndpoint, resource: meta.resource }, now, null, meta.scopes);
    await deps.save(serverId, record);
    return { status: 'ok', record };
  } catch (e) {
    deps.cancel();
    return { status: 'failed', message: e instanceof Error ? e.message : String(e) };
  }
}

const refreshing = new Map<string, Promise<McpOAuthRecord>>();

/**
 * A valid access token for the server, refreshed when about to expire, or
 * null when there is no OAuth record. Refreshes run one at a time per
 * server (the refresh token rotates). A dead refresh token (`invalid_grant`)
 * keeps the record but drops its tokens, so [needsLogin] is true and the
 * person signs in again with their client and scopes still known.
 */
export async function oauthAccessToken(serverId: string, deps: Pick<McpOAuthDeps, 'fetch' | 'load' | 'save' | 'now'>): Promise<string | null> {
  const rec = await deps.load(serverId);
  if (!rec || !rec.accessToken) return null;
  if (rec.expiresAt === null || rec.expiresAt - REFRESH_MARGIN_MS > deps.now()) return rec.accessToken;
  if (!rec.refreshToken) {
    await deps.save(serverId, { ...rec, accessToken: '' });
    return null;
  }
  let pending = refreshing.get(serverId);
  if (!pending) {
    pending = (async () => {
      try {
        const r = await postToken(deps.fetch, rec.tokenEndpoint, {
          grant_type: 'refresh_token',
          refresh_token: rec.refreshToken as string,
          client_id: rec.clientId,
          ...(rec.clientSecret ? { client_secret: rec.clientSecret } : {}),
          ...resourceParam(rec.issuer, rec.resource),
        });
        const next = toRecord(r, rec, deps.now(), rec, rec.scopes);
        await deps.save(serverId, next);
        return next;
      } catch (e) {
        if (e instanceof OAuthError && (e.code === 'invalid_grant' || e.code === 'invalid_client')) {
          await deps.save(serverId, { ...rec, accessToken: '', refreshToken: null });
        }
        throw e;
      } finally {
        refreshing.delete(serverId);
      }
    })();
    refreshing.set(serverId, pending);
  }
  try {
    return (await pending).accessToken;
  } catch (e) {
    if (e instanceof OAuthError && (e.code === 'invalid_grant' || e.code === 'invalid_client')) return null;
    throw e;
  }
}

/** Whether the server was signed in with OAuth and now needs the person to sign in again. */
export function needsLogin(rec: McpOAuthRecord | null): boolean {
  return rec !== null && !rec.accessToken;
}

// Scopes, in words for the consent sheet

export type ScopeKind = 'read' | 'write' | 'other';

/** A scope as a person reads it: read or write by its name, never by guessing what it does. */
export function scopeKind(scope: string): ScopeKind {
  const s = scope.toLowerCase();
  if (/(write|create|update|delete|edit|admin|manage|post|send|full)/.test(s)) return 'write';
  if (/(read|view|get|list|search|profile|email|openid)/.test(s)) return 'read';
  return 'other';
}
