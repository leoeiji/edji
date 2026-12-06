import {
  NO_CONNECTIONS,
  connectedProviders,
  listAllModels,
  localOptions,
  modelRef,
  openRouterOptions,
  parseModelRef,
  readiness,
} from '../providers';

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

describe('model names', () => {
  it('reads the provider prefix and keeps the rest as the id, slashes and colons included', () => {
    expect(parseModelRef('chatgpt:gpt-a')).toEqual({ provider: 'chatgpt', id: 'gpt-a' });
    expect(parseModelRef('openrouter:anthropic/claude:beta')).toEqual({ provider: 'openrouter', id: 'anthropic/claude:beta' });
    expect(parseModelRef('local:llama3.2:8b')).toEqual({ provider: 'local', id: 'llama3.2:8b' });
    expect(modelRef('local', 'qwen')).toBe('local:qwen');
  });

  it('reads a name without a known prefix as an OpenRouter id, as saved before providers', () => {
    expect(parseModelRef('autor/modelo')).toEqual({ provider: 'openrouter', id: 'autor/modelo' });
    expect(parseModelRef('deepseek/deepseek-r1:free')).toEqual({ provider: 'openrouter', id: 'deepseek/deepseek-r1:free' });
  });
});

describe('readiness', () => {
  const or = { ...NO_CONNECTIONS, openrouterKey: 'k' };
  it('needs a provider, then a model, then that model’s provider', () => {
    expect(readiness(NO_CONNECTIONS, 'chatgpt:a')).toBe('noProvider');
    expect(readiness(or, null)).toBe('noModel');
    expect(readiness(or, 'chatgpt:a')).toBe('providerOff');
    expect(readiness(or, 'openrouter:a/b')).toBe('ok');
    expect(readiness({ ...NO_CONNECTIONS, chatgpt: true }, 'chatgpt:a')).toBe('ok');
    expect(readiness({ ...NO_CONNECTIONS, localUrl: 'http://x/v1' }, 'local:m')).toBe('ok');
  });

  it('lists the connected providers in a fixed order', () => {
    expect(connectedProviders({ openrouterKey: 'k', chatgpt: true, localUrl: 'http://x', localKey: null })).toEqual(['chatgpt', 'openrouter', 'local']);
  });
});

describe('model lists', () => {
  it('reads OpenRouter prices per million tokens and whether a model reads images', () => {
    expect(
      openRouterOptions({
        data: [
          { id: 'a/b', name: 'A B', pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text', 'image'] } },
          { id: 'c/d:free', pricing: { prompt: '0', completion: '0' } },
          { name: 'sem id' },
        ],
      }),
    ).toEqual([
      { ref: 'openrouter:a/b', provider: 'openrouter', id: 'a/b', name: 'A B', input: 3, output: 15, image: true },
      { ref: 'openrouter:c/d:free', provider: 'openrouter', id: 'c/d:free', name: 'c/d:free', input: null, output: null, image: null },
    ]);
  });

  it('reads an OpenAI-compatible server list', () => {
    expect(localOptions({ data: [{ id: 'llama3.2' }, { object: 'x' }] })).toEqual([
      { ref: 'local:llama3.2', provider: 'local', id: 'llama3.2', name: 'llama3.2', input: null, output: null, image: null },
    ]);
  });

  it('lists every connected provider, and one failing does not hide the others', async () => {
    const fetch = jest.fn(async () => new Response('nope', { status: 500 }));
    const result = await listAllModels(
      { ...NO_CONNECTIONS, openrouterKey: 'k', localUrl: 'http://192.168.0.10:11434/v1/' },
      {
        chatgpt: { fetch, load: async () => null, save: async () => {}, now: () => 0 },
        fetch: fetch as unknown as typeof globalThis.fetch,
        openRouter: async () => ({ data: [{ id: 'a/b' }] }),
      },
    );
    expect(result.map((r) => [r.provider, r.status])).toEqual([
      ['openrouter', 'ok'],
      ['local', 'failed'],
    ]);
    expect(fetch).toHaveBeenCalledWith('http://192.168.0.10:11434/v1/models', {});
  });
});
