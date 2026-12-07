import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

/**
 * Sign in with ChatGPT (spike): the person's ChatGPT Plus/Pro plan pays for
 * the model instead of a per-token key. OAuth with PKCE against
 * auth.openai.com, dynamic client registration (`dynamic_agent_client`), the
 * callback on a loopback listener on the phone (the only redirect OpenAI
 * documents for plan usage), then the public Responses API with the OAuth
 * access token. Everything here is pure or takes its I/O as [ChatGptDeps], so
 * the flow is tested without a phone; the native side only binds 127.0.0.1.
 *
 * Plan-usage limits that shape the requests (OpenAI's "Preview limitations"):
 * `store: false` and `stream: true` always; function tools inside a
 * namespace; no `temperature`, `top_p`,
 * `max_output_tokens`, `previous_response_id` and a few more (see
 * [UNSUPPORTED]); no audio, file uploads or embeddings.
 */

export const AUTHORIZE_URL = 'https://auth.openai.com/api/accounts/authorize';
export const TOKEN_URL = 'https://auth.openai.com/api/accounts/oauth/token';
export const API_BASE = 'https://api.openai.com/v1';
export const ISSUER = 'https://auth.openai.com';
export const SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
export const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const DYNAMIC_CLIENT = 'dynamic_agent_client';
const AGENT_NAME = 'Edji';
const CALLBACK_PATH = '/auth/callback';
/** The one namespace the Edji's function tools go in. */
const NAMESPACE = 'edji';
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
/** Refresh this long before the access token expires. */
const REFRESH_MARGIN_MS = 2 * 60_000;

/** Request fields the plan-usage route refuses; the fetch wrapper drops them. */
export const UNSUPPORTED = [
  'background',
  'conversation',
  'max_output_tokens',
  'max_tool_calls',
  'metadata',
  'moderation',
  'prompt',
  'prompt_cache_retention',
  'previous_response_id',
  'safety_identifier',
  'temperature',
  'top_logprobs',
  'top_p',
  'truncation',
  'user',
] as const;

/** What is kept in the secure store, one record (one ChatGPT account). */
export type ChatGptAuth = {
  clientId: string;
  hostId: string;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  /** Epoch ms. */
  expiresAt: number;
  scopes: string[];
  email: string | null;
  plan: string | null;
};

export type ChatGptModelInfo = { id: string; name: string };

export type SignInResult = { status: 'ok'; auth: ChatGptAuth } | { status: 'denied' | 'no-plan' | 'failed'; message: string };

export type ChatGptDeps = {
  fetch: typeof globalThis.fetch;
  load(): Promise<ChatGptAuth | null>;
  save(auth: ChatGptAuth | null): Promise<void>;
  /** Native: PKCE pair, state, nonce and a fresh host id. */
  pkce(): { verifier: string; challenge: string; state: string; nonce: string; hostId: string };
  /** Native: binds 127.0.0.1 and returns the port. */
  listen(): Promise<number>;
  awaitCallback(timeoutMs: number): Promise<Record<string, string>>;
  cancel(): void;
  openUrl(url: string): Promise<void>;
  now(): number;
};

export function redirectUri(port: number): string {
  return `http://127.0.0.1:${port}${CALLBACK_PATH}`;
}

/** The authorize URL; [registered] reuses the issued client, else registers a new one. */
export function authorizeUrl(p: {
  port: number;
  challenge: string;
  state: string;
  nonce: string;
  hostId: string;
  registered?: { clientId: string; idToken: string | null } | null;
}): string {
  const q: [string, string][] = [
    ['client_id', p.registered?.clientId ?? DYNAMIC_CLIENT],
    ['response_type', 'code'],
    ['redirect_uri', redirectUri(p.port)],
    ['scope', SCOPES],
    ['resource', API_BASE],
    ['state', p.state],
    ['nonce', p.nonce],
    ['code_challenge_method', 'S256'],
    ['code_challenge', p.challenge],
    ['ext_agent_host_id', p.hostId],
  ];
  if (!p.registered) q.push(['agent_name_hint', AGENT_NAME]);
  if (p.registered?.idToken) q.push(['id_token_hint', p.registered.idToken]);
  return `${AUTHORIZE_URL}?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

export type CallbackResult = { status: 'ok'; code: string; clientId: string } | { status: 'denied' | 'failed'; message: string };

/** Checks the callback: state first, then error, then the issued client id. */
export function readCallback(params: Record<string, string>, expect: { state: string; clientId: string | null }): CallbackResult {
  if (params.state !== expect.state) return { status: 'failed', message: 'O retorno do login não confere. Tente de novo.' };
  if (params.error === 'access_denied') return { status: 'denied', message: 'O login foi recusado.' };
  if (params.error) return { status: 'failed', message: `O login falhou (${params.error}).` };
  if (!params.code) return { status: 'failed', message: 'O login voltou sem código.' };
  const issued = params.client_id || null;
  if (!expect.clientId) {
    if (!issued || issued === DYNAMIC_CLIENT) return { status: 'failed', message: 'O registro do Edji na OpenAI não terminou.' };
    return { status: 'ok', code: params.code, clientId: issued };
  }
  if (issued && issued !== expect.clientId) return { status: 'failed', message: 'O login voltou com outro registro.' };
  return { status: 'ok', code: params.code, clientId: expect.clientId };
}

/** The claims of a JWT, without checking the signature (see [checkIdToken]). */
export function jwtClaims(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(base64UrlDecode(part)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Checks issuer, audience, expiry and nonce. The ID token comes straight from
 * the token endpoint over TLS, which OIDC Core (3.1.3.7, item 6) accepts in
 * place of the signature check; a JWKS check would need crypto RN lacks.
 */
export function checkIdToken(idToken: string, expect: { clientId: string; nonce: string; now: number }): string | null {
  const c = jwtClaims(idToken);
  if (!c) return 'ID token ilegível.';
  if (c.iss !== ISSUER && c.iss !== `${ISSUER}/`) return 'ID token de outro emissor.';
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(expect.clientId)) return 'ID token de outro cliente.';
  if (typeof c.exp === 'number' && c.exp * 1000 < expect.now - 60_000) return 'ID token vencido.';
  if (c.nonce !== expect.nonce) return 'ID token com nonce diferente.';
  return null;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  scope?: string;
};

/** Builds the stored record from a token response, keeping what a refresh may leave out. */
export function toAuth(r: TokenResponse, base: { clientId: string; hostId: string; now: number; prev?: ChatGptAuth | null }): ChatGptAuth {
  const idToken = r.id_token ?? base.prev?.idToken ?? '';
  const claims = jwtClaims(idToken) ?? {};
  const auth = claims['https://api.openai.com/auth'] as Record<string, unknown> | undefined;
  return {
    clientId: base.clientId,
    hostId: base.hostId,
    accessToken: r.access_token,
    refreshToken: r.refresh_token ?? base.prev?.refreshToken ?? '',
    idToken,
    expiresAt: base.now + (r.expires_in ?? 3600) * 1000,
    scopes: r.scope ? r.scope.split(' ').filter(Boolean) : (base.prev?.scopes ?? []),
    email: typeof claims.email === 'string' ? claims.email : (base.prev?.email ?? null),
    plan: typeof auth?.chatgpt_plan_type === 'string' ? auth.chatgpt_plan_type : (base.prev?.plan ?? null),
  };
}

async function postForm(fetchFn: typeof globalThis.fetch, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: Object.entries(body)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&'),
  });
  const text = await res.text();
  if (!res.ok) {
    let code = `${res.status}`;
    try {
      code = (JSON.parse(text) as { error?: string }).error ?? code;
    } catch {}
    throw new TokenError(code);
  }
  return JSON.parse(text) as TokenResponse;
}

export class TokenError extends Error {
  constructor(readonly code: string) {
    super(`token endpoint: ${code}`);
  }
}

/**
 * The whole sign-in: listener first, then the browser, then the callback,
 * the code exchange and the checks. Never throws.
 */
export async function signIn(deps: ChatGptDeps): Promise<SignInResult> {
  const prev = await deps.load();
  const p = deps.pkce();
  const hostId = prev?.hostId ?? p.hostId;
  try {
    const port = await deps.listen();
    const callback = deps.awaitCallback(SIGN_IN_TIMEOUT_MS);
    await deps.openUrl(
      authorizeUrl({ port, challenge: p.challenge, state: p.state, nonce: p.nonce, hostId, registered: prev ? { clientId: prev.clientId, idToken: prev.idToken } : null }),
    );
    const read = readCallback(await callback, { state: p.state, clientId: prev?.clientId ?? null });
    if (read.status !== 'ok') return read;
    const token = await postForm(deps.fetch, {
      grant_type: 'authorization_code',
      client_id: read.clientId,
      code: read.code,
      code_verifier: p.verifier,
      redirect_uri: redirectUri(port),
      resource: API_BASE,
    });
    const auth = toAuth(token, { clientId: read.clientId, hostId, now: deps.now() });
    const bad = checkIdToken(auth.idToken, { clientId: read.clientId, nonce: p.nonce, now: deps.now() });
    if (bad) return { status: 'failed', message: bad };
    if (!auth.scopes.includes(PLAN_SCOPE)) {
      await deps.save(auth);
      return { status: 'no-plan', message: 'Entrou, mas o uso do plano não foi liberado para o Edji.' };
    }
    await deps.save(auth);
    return { status: 'ok', auth };
  } catch (e) {
    deps.cancel();
    return { status: 'failed', message: e instanceof Error ? e.message : String(e) };
  }
}

let refreshing: Promise<ChatGptAuth> | null = null;

/**
 * A valid access token, refreshing it when it is about to expire. Refreshes
 * run one at a time because the refresh token rotates. `invalid_grant` signs
 * the person out (the record is dropped), so the next call asks to sign in.
 */
export async function accessToken(deps: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>): Promise<string> {
  const auth = await deps.load();
  if (!auth) throw new Error('ChatGPT não conectado.');
  if (auth.expiresAt - REFRESH_MARGIN_MS > deps.now()) return auth.accessToken;
  refreshing ??= (async () => {
    try {
      const r = await postForm(deps.fetch, {
        grant_type: 'refresh_token',
        client_id: auth.clientId,
        refresh_token: auth.refreshToken,
        resource: API_BASE,
      });
      const next = toAuth(r, { clientId: auth.clientId, hostId: auth.hostId, now: deps.now(), prev: auth });
      await deps.save(next);
      return next;
    } catch (e) {
      if (e instanceof TokenError && e.code === 'invalid_grant') await deps.save(null);
      throw e;
    } finally {
      refreshing = null;
    }
  })();
  return (await refreshing).accessToken;
}

/** Models the plan offers, as OpenAI lists them for this account (only `visibility: "list"`). */
export async function listModels(deps: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>): Promise<ChatGptModelInfo[]> {
  const token = await accessToken(deps);
  const res = await deps.fetch(`${API_BASE}/models`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`models ${res.status}`);
  return parseModels(await res.json());
}

export function parseModels(body: unknown): ChatGptModelInfo[] {
  const list = (body as { data?: unknown; models?: unknown })?.data ?? (body as { models?: unknown })?.models;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: Record<string, unknown>) => {
    if (m.visibility !== undefined && m.visibility !== 'list') return [];
    const id = typeof m.slug === 'string' ? m.slug : typeof m.id === 'string' ? m.id : null;
    if (!id) return [];
    return [{ id, name: typeof m.display_name === 'string' ? m.display_name : id }];
  });
}

/** Rewrites a Responses API body for the plan-usage route: no storage, always streaming, no refused fields. */
export function planRequestBody(body: string): string {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return body;
  }
  for (const key of UNSUPPORTED) delete json[key];
  json.store = false;
  json.stream = true;
  // The route wants function tools grouped in a namespace; the model still calls them by their bare names.
  if (Array.isArray(json.tools)) {
    const tools = json.tools as { type?: string }[];
    const functions = tools.filter((t) => t.type === 'function');
    if (functions.length) {
      json.tools = [...tools.filter((t) => t.type !== 'function'), { type: 'namespace', name: NAMESPACE, description: 'Ferramentas do Edji.', tools: functions }];
    }
  }
  if (Array.isArray(json.input)) {
    // With store=false nothing is kept server-side: a reference to an earlier item (or a reasoning
    // item without its encrypted content) answers 404 "Item with id 'rs_…' not found", which is intermittent.
    json.input = (json.input as { type?: string; encrypted_content?: unknown }[]).filter(
      (item) => item.type !== 'item_reference' && !(item.type === 'reasoning' && !item.encrypted_content),
    );
    json.input = (json.input as { type?: string }[]).map((item) => (item.type === 'function_call' ? { ...item, namespace: NAMESPACE } : item));
  }
  return JSON.stringify(json);
}

/** A fetch that signs every request with a fresh token and fixes the Responses body. */
export function planFetch(deps: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>): typeof globalThis.fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const token = await accessToken(deps);
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = url.endsWith('/responses') && typeof init?.body === 'string' ? planRequestBody(init.body) : init?.body;
    return deps.fetch(input, { ...init, headers, body });
  }) as typeof globalThis.fetch;
}

/** The chat model on the person's ChatGPT plan, through the Responses API. */
export function chatGptModel(deps: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>, model: string): LanguageModel {
  // The key is never sent: planFetch sets the Authorization header itself.
  const provider = createOpenAI({ apiKey: 'chatgpt-plan', baseURL: API_BASE, fetch: planFetch(deps) });
  return provider.responses(model);
}

function base64UrlDecode(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of b64) {
    const i = chars.indexOf(ch);
    if (i < 0) continue;
    value = (value << 6) | i;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  return decodeURIComponent(bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join(''));
}
