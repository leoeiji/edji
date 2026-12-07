import {
  accessToken,
  authorizeUrl,
  checkIdToken,
  chatGptModel,
  parseModels,
  planRequestBody,
  readCallback,
  signIn,
  type ChatGptAuth,
  type ChatGptDeps,
} from '../chatgpt';
import { streamText } from 'ai';

const NOW = 1_800_000_000_000;

function jwt(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'RS256' })}.${b64(claims)}.sig`;
}

function idToken(over: Record<string, unknown> = {}) {
  return jwt({
    iss: 'https://auth.openai.com',
    aud: ['oaiapp_123'],
    exp: NOW / 1000 + 3600,
    nonce: 'n0',
    email: 'pessoa@exemplo.com',
    'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' },
    ...over,
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function fakeDeps(over: Partial<ChatGptDeps> = {}): ChatGptDeps & { saved: (ChatGptAuth | null)[]; opened: string[] } {
  let stored: ChatGptAuth | null = null;
  const saved: (ChatGptAuth | null)[] = [];
  const opened: string[] = [];
  return {
    saved,
    opened,
    fetch: jest.fn(),
    load: async () => stored,
    save: async (a) => {
      stored = a;
      saved.push(a);
    },
    pkce: () => ({ verifier: 'v0', challenge: 'c0', state: 's0', nonce: 'n0', hostId: 'urn:uuid:h0' }),
    listen: async () => 1455,
    awaitCallback: async () => ({ state: 's0', code: 'code0', client_id: 'oaiapp_123' }),
    cancel: jest.fn(),
    openUrl: async (u) => {
      opened.push(u);
    },
    now: () => NOW,
    ...over,
  };
}

function authRecord(over: Partial<ChatGptAuth> = {}): ChatGptAuth {
  return {
    clientId: 'oaiapp_123',
    hostId: 'urn:uuid:h0',
    accessToken: 'at0',
    refreshToken: 'rt0',
    idToken: idToken(),
    expiresAt: NOW + 3600_000,
    scopes: ['chatgpt.tokens.use.direct'],
    email: 'pessoa@exemplo.com',
    plan: 'plus',
    ...over,
  };
}

describe('authorizeUrl', () => {
  it('registers a new client with the loopback redirect, plan scopes and the agent name', () => {
    const url = new URL(authorizeUrl({ port: 1455, challenge: 'c0', state: 's0', nonce: 'n0', hostId: 'urn:uuid:h0' }));
    expect(url.origin + url.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
    const q = url.searchParams;
    expect(q.get('client_id')).toBe('dynamic_agent_client');
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:1455/auth/callback');
    expect(q.get('scope')).toContain('chatgpt.tokens.use.direct');
    expect(q.get('resource')).toBe('https://api.openai.com/v1');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('agent_name_hint')).toBe('Edji');
    expect(q.get('ext_agent_host_id')).toBe('urn:uuid:h0');
  });

  it('reuses the issued client and hints the account on a returning sign-in', () => {
    const q = new URL(
      authorizeUrl({ port: 40000, challenge: 'c', state: 's', nonce: 'n', hostId: 'h', registered: { clientId: 'oaiapp_123', idToken: 'idt' } }),
    ).searchParams;
    expect(q.get('client_id')).toBe('oaiapp_123');
    expect(q.get('agent_name_hint')).toBeNull();
    expect(q.get('id_token_hint')).toBe('idt');
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:40000/auth/callback');
  });
});

describe('readCallback', () => {
  it('rejects a callback with another state before anything else', () => {
    expect(readCallback({ state: 'x', error: 'access_denied' }, { state: 's0', clientId: null }).status).toBe('failed');
  });

  it('reports a refusal', () => {
    expect(readCallback({ state: 's0', error: 'access_denied' }, { state: 's0', clientId: null }).status).toBe('denied');
  });

  it('needs an issued client id on a first registration', () => {
    expect(readCallback({ state: 's0', code: 'c' }, { state: 's0', clientId: null }).status).toBe('failed');
    expect(readCallback({ state: 's0', code: 'c', client_id: 'dynamic_agent_client' }, { state: 's0', clientId: null }).status).toBe('failed');
    expect(readCallback({ state: 's0', code: 'c', client_id: 'oaiapp_1' }, { state: 's0', clientId: null })).toEqual({
      status: 'ok',
      code: 'c',
      clientId: 'oaiapp_1',
    });
  });

  it('keeps the saved client on reauthorization and rejects a different one', () => {
    expect(readCallback({ state: 's0', code: 'c' }, { state: 's0', clientId: 'oaiapp_1' })).toMatchObject({ status: 'ok', clientId: 'oaiapp_1' });
    expect(readCallback({ state: 's0', code: 'c', client_id: 'oaiapp_2' }, { state: 's0', clientId: 'oaiapp_1' }).status).toBe('failed');
  });
});

describe('checkIdToken', () => {
  const expect0 = { clientId: 'oaiapp_123', nonce: 'n0', now: NOW };
  it('accepts a matching token', () => expect(checkIdToken(idToken(), expect0)).toBeNull());
  it('rejects another issuer, audience, nonce or an expired token', () => {
    expect(checkIdToken(idToken({ iss: 'https://evil.example' }), expect0)).not.toBeNull();
    expect(checkIdToken(idToken({ aud: 'other' }), expect0)).not.toBeNull();
    expect(checkIdToken(idToken({ nonce: 'x' }), expect0)).not.toBeNull();
    expect(checkIdToken(idToken({ exp: NOW / 1000 - 3600 }), expect0)).not.toBeNull();
  });
});

describe('signIn', () => {
  it('listens before opening the browser, exchanges the code and saves the account', async () => {
    const order: string[] = [];
    const deps = fakeDeps({
      listen: async () => {
        order.push('listen');
        return 1455;
      },
    });
    deps.openUrl = async (u) => {
      order.push('open');
      deps.opened.push(u);
    };
    (deps.fetch as jest.Mock).mockResolvedValue(
      json({ access_token: 'at1', refresh_token: 'rt1', id_token: idToken(), expires_in: 3600, scope: 'openid chatgpt.tokens.use.direct' }),
    );
    const r = await signIn(deps);
    expect(order).toEqual(['listen', 'open']);
    expect(r.status).toBe('ok');
    const [url, init] = (deps.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://auth.openai.com/api/accounts/oauth/token');
    const body = new URLSearchParams(init.body);
    expect(Object.fromEntries(body)).toEqual({
      grant_type: 'authorization_code',
      client_id: 'oaiapp_123',
      code: 'code0',
      code_verifier: 'v0',
      redirect_uri: 'http://127.0.0.1:1455/auth/callback',
      resource: 'https://api.openai.com/v1',
    });
    expect(deps.saved.at(-1)).toMatchObject({ accessToken: 'at1', refreshToken: 'rt1', email: 'pessoa@exemplo.com', plan: 'plus', expiresAt: NOW + 3600_000 });
  });

  it('says so when the plan scope was not granted', async () => {
    const deps = fakeDeps();
    (deps.fetch as jest.Mock).mockResolvedValue(json({ access_token: 'at1', refresh_token: 'rt1', id_token: idToken(), scope: 'openid email' }));
    expect((await signIn(deps)).status).toBe('no-plan');
  });

  it('never throws and closes the listener when the callback fails', async () => {
    const deps = fakeDeps({ awaitCallback: async () => Promise.reject(new Error('sign-in timed out')) });
    expect(await signIn(deps)).toEqual({ status: 'failed', message: 'sign-in timed out' });
    expect(deps.cancel).toHaveBeenCalled();
  });
});

describe('accessToken', () => {
  it('uses the saved token while it is fresh', async () => {
    const deps = fakeDeps();
    await deps.save(authRecord());
    expect(await accessToken(deps)).toBe('at0');
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('refreshes once near expiry, rotating the refresh token, even with calls in parallel', async () => {
    const deps = fakeDeps();
    await deps.save(authRecord({ expiresAt: NOW + 30_000 }));
    (deps.fetch as jest.Mock).mockResolvedValue(json({ access_token: 'at2', refresh_token: 'rt2', expires_in: 3600 }));
    const [a, b] = await Promise.all([accessToken(deps), accessToken(deps)]);
    expect([a, b]).toEqual(['at2', 'at2']);
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    const body = Object.fromEntries(new URLSearchParams((deps.fetch as jest.Mock).mock.calls[0][1].body));
    expect(body).toEqual({ grant_type: 'refresh_token', client_id: 'oaiapp_123', refresh_token: 'rt0', resource: 'https://api.openai.com/v1' });
    expect(await deps.load()).toMatchObject({ accessToken: 'at2', refreshToken: 'rt2', email: 'pessoa@exemplo.com' });
  });

  it('signs out when the refresh token is no longer valid', async () => {
    const deps = fakeDeps();
    await deps.save(authRecord({ expiresAt: NOW - 1 }));
    (deps.fetch as jest.Mock).mockResolvedValue(json({ error: 'invalid_grant' }, 400));
    await expect(accessToken(deps)).rejects.toThrow('invalid_grant');
    expect(await deps.load()).toBeNull();
  });
});

describe('parseModels', () => {
  it('keeps only listed models, with their display names', () => {
    expect(
      parseModels({
        data: [
          { slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' },
          { slug: 'gpt-hidden', visibility: 'hide' },
          { id: 'gpt-b' },
        ],
      }),
    ).toEqual([
      { id: 'gpt-a', name: 'GPT A' },
      { id: 'gpt-b', name: 'gpt-b' },
    ]);
  });
});

describe('planRequestBody', () => {
  it('forces no storage and streaming and drops refused fields', () => {
    const out = JSON.parse(planRequestBody(JSON.stringify({ model: 'm', input: [], temperature: 0.2, max_output_tokens: 10, store: true })));
    expect(out).toEqual({ model: 'm', input: [], store: false, stream: true });
  });

  it('drops item references and reasoning items that cannot be replayed without storage', () => {
    const out = JSON.parse(
      planRequestBody(
        JSON.stringify({ input: [{ role: 'user', content: 'oi' }, { type: 'item_reference', id: 'rs_1' }, { type: 'reasoning', id: 'rs_2' }, { type: 'reasoning', id: 'rs_3', encrypted_content: 'x' }] }),
      ),
    );
    expect(out.input).toEqual([{ role: 'user', content: 'oi' }, { type: 'reasoning', id: 'rs_3', encrypted_content: 'x' }]);
  });

  it('groups function tools in one namespace and marks earlier calls with it', () => {
    const out = JSON.parse(
      planRequestBody(
        JSON.stringify({
          tools: [{ type: 'function', name: 'clock', parameters: {} }, { type: 'web_search' }],
          input: [{ role: 'user', content: 'oi' }, { type: 'function_call', call_id: 'c1', name: 'clock', arguments: '{}' }],
        }),
      ),
    );
    expect(out.tools).toEqual([
      { type: 'web_search' },
      { type: 'namespace', name: 'edji', description: 'Ferramentas do Edji.', tools: [{ type: 'function', name: 'clock', parameters: {} }] },
    ]);
    expect(out.input[1]).toMatchObject({ type: 'function_call', name: 'clock', namespace: 'edji' });
    expect(out.input[0]).toEqual({ role: 'user', content: 'oi' });
  });
});

describe('chatGptModel', () => {
  it('streams a Responses API turn with the bearer token and a plan-safe body', async () => {
    const deps = fakeDeps();
    await deps.save(authRecord());
    const events = [
      { type: 'response.created', response: { id: 'r1', created_at: 1, model: 'gpt-a' } },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'm1' } },
      { type: 'response.output_text.delta', item_id: 'm1', delta: 'Oi' },
      { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'm1' } },
      { type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 1 } } },
    ];
    (deps.fetch as jest.Mock).mockResolvedValue(
      new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } }),
    );
    const result = streamText({ model: chatGptModel(deps, 'gpt-a'), prompt: 'oi', temperature: 0.5, maxOutputTokens: 100 });
    let text = '';
    for await (const d of result.textStream) text += d;
    expect(text).toBe('Oi');
    const [url, init] = (deps.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toBe('https://api.openai.com/v1/responses');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer at0');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: 'gpt-a', store: false, stream: true });
    expect(body.temperature).toBeUndefined();
    expect(body.max_output_tokens).toBeUndefined();
  });
});
