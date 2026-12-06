import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { fetch as expoFetch } from 'expo/fetch';
import { chatGptModel, listModels as listChatGptModels, type ChatGptDeps } from './chatgpt';
import { fetchOpenRouterModels, openRouterModel } from './openrouter';

/**
 * Model providers (ADR 0022). Several can be connected at once; a model is
 * named `<provider>:<id>` (`chatgpt:gpt-6.1`, `openrouter:anthropic/claude-sonnet-5.5`,
 * `local:llama3.2`), so each slot (conversation, light) can come from any of
 * them. A name without a known prefix is an OpenRouter id, as saved before
 * providers existed.
 */
export type ProviderId = 'chatgpt' | 'openrouter' | 'local';

export const PROVIDERS: readonly ProviderId[] = ['chatgpt', 'openrouter', 'local'];

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  chatgpt: 'ChatGPT',
  openrouter: 'OpenRouter',
  local: 'Servidor local',
};

/** What is connected. Only flags and addresses: tokens stay in their own store entries. */
export type Connections = {
  /** OpenRouter key; also what the memory's embeddings use (ADR 0012). */
  openrouterKey: string | null;
  /** Signed in with ChatGPT with plan usage granted. */
  chatgpt: boolean;
  /** OpenAI-compatible server (Ollama, LM Studio), e.g. `http://192.168.0.10:11434/v1`. */
  localUrl: string | null;
  localKey: string | null;
};

export const NO_CONNECTIONS: Connections = { openrouterKey: null, chatgpt: false, localUrl: null, localKey: null };

export type ModelRef = { provider: ProviderId; id: string };

export function parseModelRef(ref: string): ModelRef {
  const i = ref.indexOf(':');
  const head = i > 0 ? ref.slice(0, i) : '';
  if ((PROVIDERS as readonly string[]).includes(head)) return { provider: head as ProviderId, id: ref.slice(i + 1) };
  return { provider: 'openrouter', id: ref };
}

export function modelRef(provider: ProviderId, id: string): string {
  return `${provider}:${id}`;
}

export function isConnected(c: Connections, provider: ProviderId): boolean {
  if (provider === 'openrouter') return !!c.openrouterKey;
  if (provider === 'chatgpt') return c.chatgpt;
  return !!c.localUrl;
}

export function connectedProviders(c: Connections): ProviderId[] {
  return PROVIDERS.filter((p) => isConnected(c, p));
}

/**
 * Whether [model] can run now. Checked before anything leaves the device:
 * no provider or no model means no network call at all.
 */
export type Readiness = 'ok' | 'noProvider' | 'noModel' | 'providerOff';

export function readiness(c: Connections, model: string | null): Readiness {
  if (!connectedProviders(c).length) return 'noProvider';
  if (!model) return 'noModel';
  return isConnected(c, parseModelRef(model).provider) ? 'ok' : 'providerOff';
}

/** Builds a model from its name, on whichever provider it belongs to. */
export type CreateModel = (connections: Connections, model: string) => LanguageModel;

/** The real [CreateModel]; [chatgpt] is the sign-in's I/O, injected so this module stays testable. */
export function providerModels(chatgpt: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>): CreateModel {
  return (c, model) => {
    const { provider, id } = parseModelRef(model);
    if (provider === 'chatgpt') return chatGptModel(chatgpt, id);
    if (provider === 'local') return localModel(c, id);
    return openRouterModel(c.openrouterKey ?? '', id);
  };
}

/** Chat Completions on an OpenAI-compatible server in the person's network. */
export function localModel(c: Pick<Connections, 'localUrl' | 'localKey'>, id: string): LanguageModel {
  const provider = createOpenAI({
    baseURL: (c.localUrl ?? '').replace(/\/+$/, ''),
    apiKey: c.localKey ?? 'local',
    fetch: expoFetch as unknown as typeof globalThis.fetch,
  });
  return provider.chat(id);
}

/** One model in the picker. Prices in US$ per million tokens; null when free or unknown. */
export type ModelOption = { ref: string; provider: ProviderId; id: string; name: string; input: number | null; output: number | null; image: boolean | null };

/** OpenRouter's public list (`/api/v1/models`), as options. */
export function openRouterOptions(body: unknown): ModelOption[] {
  const list = (body as { data?: unknown })?.data;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: Record<string, unknown>) => {
    if (typeof m.id !== 'string') return [];
    const pricing = (m.pricing ?? {}) as Record<string, unknown>;
    const modalities = ((m.architecture ?? {}) as { input_modalities?: unknown }).input_modalities;
    return [
      {
        ref: modelRef('openrouter', m.id),
        provider: 'openrouter' as const,
        id: m.id,
        name: typeof m.name === 'string' ? m.name : m.id,
        input: perMillion(pricing.prompt),
        output: perMillion(pricing.completion),
        image: Array.isArray(modalities) ? modalities.includes('image') : null,
      },
    ];
  });
}

/** `/v1/models` of an OpenAI-compatible server, as options. */
export function localOptions(body: unknown): ModelOption[] {
  const list = (body as { data?: unknown })?.data;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: Record<string, unknown>) =>
    typeof m.id === 'string' ? [{ ref: modelRef('local', m.id), provider: 'local' as const, id: m.id, name: m.id, input: null, output: null, image: null }] : [],
  );
}

function perMillion(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n * 1_000_000 : null;
}

export type ProviderModels = { provider: ProviderId; status: 'ok'; models: ModelOption[] } | { provider: ProviderId; status: 'failed'; message: string };

/** The models of every connected provider. One failing doesn't hide the others. */
export async function listAllModels(
  c: Connections,
  deps: { chatgpt: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>; fetch: typeof globalThis.fetch; openRouter?: () => Promise<unknown> },
): Promise<ProviderModels[]> {
  const load: Record<ProviderId, () => Promise<ModelOption[]>> = {
    chatgpt: async () =>
      (await listChatGptModels(deps.chatgpt)).map((m) => ({ ref: modelRef('chatgpt', m.id), provider: 'chatgpt' as const, id: m.id, name: m.name, input: null, output: null, image: true })),
    openrouter: async () => openRouterOptions(await (deps.openRouter ?? fetchOpenRouterModels)()),
    local: async () => {
      const res = await deps.fetch(`${(c.localUrl ?? '').replace(/\/+$/, '')}/models`, c.localKey ? { headers: { Authorization: `Bearer ${c.localKey}` } } : {});
      if (!res.ok) throw new Error(`models ${res.status}`);
      return localOptions(await res.json());
    },
  };
  return Promise.all(
    connectedProviders(c).map(async (provider): Promise<ProviderModels> => {
      try {
        return { provider, status: 'ok', models: await load[provider]() };
      } catch (e) {
        return { provider, status: 'failed', message: e instanceof Error ? e.message : String(e) };
      }
    }),
  );
}
