import * as SecureStore from 'expo-secure-store';
import { loadConnections, loadModelSettings, saveApiKey, saveLightModel, saveLocalServer, saveModel } from '../settings';

jest.mock('expo-secure-store', () => {
  const mockStore = new Map<string, string>();
  return {
    mockStore,
    getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
    deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
  };
});

const store = (SecureStore as unknown as { mockStore: Map<string, string> }).mockStore;
const NONE = { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null };

beforeEach(() => store.clear());

describe('model settings', () => {
  it('saves trimmed values and reads them back', async () => {
    await saveApiKey('  sk-or-abc  ');
    await saveModel(' chatgpt:gpt-a ');
    expect(await loadModelSettings()).toEqual({ connections: { ...NONE, openrouterKey: 'sk-or-abc' }, model: 'chatgpt:gpt-a', lightModel: null });
  });

  it('an empty key deletes it, disconnecting OpenRouter', async () => {
    await saveApiKey('sk-or-abc');
    await saveApiKey('   ');
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('openrouter_api_key');
    expect((await loadConnections()).openrouterKey).toBeNull();
  });

  it('treats blank stored values as missing', async () => {
    store.set('openrouter_api_key', ' ');
    store.set('agent_model', '  ');
    expect(await loadModelSettings()).toEqual({ connections: NONE, model: null, lightModel: null });
  });

  it('reads models saved before providers as OpenRouter ids', async () => {
    store.set('openrouter_model', 'autor/modelo');
    store.set('openrouter_light_model', 'autor/leve');
    expect(await loadModelSettings()).toMatchObject({ model: 'openrouter:autor/modelo', lightModel: 'openrouter:autor/leve' });
    await saveModel('chatgpt:gpt-a');
    expect((await loadModelSettings()).model).toBe('chatgpt:gpt-a');
  });

  it('clearing the light model also drops the old one, so it does not come back', async () => {
    store.set('openrouter_light_model', 'autor/leve');
    await saveLightModel('');
    expect((await loadModelSettings()).lightModel).toBeNull();
  });

  it('counts ChatGPT as connected only with plan usage granted', async () => {
    store.set('chatgpt_auth', JSON.stringify({ scopes: ['openid'] }));
    expect((await loadConnections()).chatgpt).toBe(false);
    store.set('chatgpt_auth', JSON.stringify({ scopes: ['openid', 'chatgpt.tokens.use.direct'] }));
    expect((await loadConnections()).chatgpt).toBe(true);
    store.set('chatgpt_auth', 'not json');
    expect((await loadConnections()).chatgpt).toBe(false);
  });

  it('keeps the local key only with an address', async () => {
    await saveLocalServer(' http://192.168.0.10:11434/v1 ', 'segredo');
    expect(await loadConnections()).toMatchObject({ localUrl: 'http://192.168.0.10:11434/v1', localKey: 'segredo' });
    await saveLocalServer('', 'segredo');
    expect(await loadConnections()).toMatchObject({ localUrl: null, localKey: null });
  });
});
