import { useCallback, useEffect, useState } from 'react';
import { fetch as expoFetch } from 'expo/fetch';
import { signIn, type ChatGptAuth } from '@/agent/chatgpt';
import { chatGptDeps } from '@/agent/chatgptDeps';
import { listAllModels, NO_CONNECTIONS, type Connections, type ProviderModels } from '@/agent/providers';
import { loadModelSettings, saveApiKey, saveLightModel, saveLocalServer, saveModel } from '@/agent/settings';

export type ProvidersState = {
  connections: Connections;
  chatgpt: ChatGptAuth | null;
  model: string | null;
  lightModel: string | null;
  /** Models of each connected provider; null until asked for. */
  models: ProviderModels[] | null;
  loadingModels: boolean;
};

/**
 * Providers and model slots for the settings (ADR 0022). Every change is
 * saved at once and the state read back from the store, so what the screen
 * shows is what the agent will use.
 */
export function useProviders() {
  const [state, setState] = useState<ProvidersState>({
    connections: NO_CONNECTIONS,
    chatgpt: null,
    model: null,
    lightModel: null,
    models: null,
    loadingModels: false,
  });

  const reload = useCallback(async () => {
    const [settings, chatgpt] = await Promise.all([loadModelSettings(), chatGptDeps.load()]);
    setState((s) => ({ ...s, ...settings, chatgpt }));
    return settings;
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const loadModels = useCallback(async () => {
    setState((s) => ({ ...s, loadingModels: true }));
    const { connections } = await reload();
    const models = await listAllModels(connections, { chatgpt: chatGptDeps, fetch: expoFetch as unknown as typeof globalThis.fetch });
    setState((s) => ({ ...s, models, loadingModels: false }));
  }, [reload]);

  /** Opens the ChatGPT sign-in; resolves with a message for the person, or null when it worked. */
  const connectChatGpt = useCallback(async (): Promise<string | null> => {
    const r = await signIn(chatGptDeps);
    await reload();
    setState((s) => ({ ...s, models: null }));
    return r.status === 'ok' ? null : r.message;
  }, [reload]);

  const disconnectChatGpt = useCallback(async () => {
    // Drops the tokens on this phone; revoking is in ChatGPT's settings (ADR 0022).
    await chatGptDeps.save(null);
    await reload();
    setState((s) => ({ ...s, models: null }));
  }, [reload]);

  const setOpenRouterKey = useCallback(
    async (key: string) => {
      await saveApiKey(key);
      await reload();
      setState((s) => ({ ...s, models: null }));
    },
    [reload],
  );

  const setLocalServer = useCallback(
    async (url: string, key: string) => {
      await saveLocalServer(url, key);
      await reload();
      setState((s) => ({ ...s, models: null }));
    },
    [reload],
  );

  const pick = useCallback(
    async (slot: 'model' | 'lightModel', ref: string) => {
      await (slot === 'model' ? saveModel(ref) : saveLightModel(ref));
      await reload();
    },
    [reload],
  );

  return { state, loadModels, connectChatGpt, disconnectChatGpt, setOpenRouterKey, setLocalServer, pick };
}

export type Providers = ReturnType<typeof useProviders>;
