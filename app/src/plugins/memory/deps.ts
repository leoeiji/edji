import { embedMany, type LanguageModel } from 'ai';
import { openRouterEmbeddingModel, openRouterModel } from '@/agent/openrouter';
import { loadModelSettings, type ModelSettings } from '@/agent/settings';
import type { Embedder } from './search';

/**
 * Embedding model on OpenRouter (ADR 0012). Multilingual, cheap, and takes
 * shorter vectors; changing it only means indexing again, since each vector
 * keeps the model it came from.
 */
export const EMBEDDING_MODEL = 'openai/text-embedding-3-small';
/** Asked of the model: enough for a few thousand personal notes, 2 KB each. */
export const EMBEDDING_DIMENSIONS = 512;

/** Embeds on OpenRouter with the person's key. Never throws: a failure is null and search falls back to full text. */
export function openRouterEmbedder(apiKey: string): Embedder {
  return {
    model: EMBEDDING_MODEL,
    async embed(values, signal) {
      try {
        const { embeddings } = await embedMany({
          model: openRouterEmbeddingModel(apiKey, EMBEDDING_MODEL, EMBEDDING_DIMENSIONS),
          values,
          maxRetries: 1,
          abortSignal: signal,
        });
        return embeddings.map((e) => Float32Array.from(e));
      } catch {
        return null;
      }
    },
  };
}

/** What the memory needs from outside: injected in tests. */
export type MemoryDeps = {
  loadSettings(): Promise<ModelSettings>;
  /** Null without a key: nothing leaves the device. */
  embedder(): Promise<Embedder | null>;
  createModel(apiKey: string, model: string): LanguageModel;
  now(): number;
};

export const DEFAULT_DEPS: MemoryDeps = {
  loadSettings: loadModelSettings,
  embedder: async () => {
    const { apiKey } = await loadModelSettings();
    return apiKey ? openRouterEmbedder(apiKey) : null;
  },
  createModel: openRouterModel,
  now: Date.now,
};
