import { useCallback, useEffect, useState } from 'react';
import { fetch as expoFetch } from 'expo/fetch';
import { EdjiAssistant, type SttConfig } from '../../../modules/edji-assistant';
import { loadConnections } from '@/agent/settings';
import { OPENROUTER_TRANSCRIPTION_MODELS_URL, STT_CLOUD_ENGINE, transcriptionModels, type TranscriptionModel } from '@/core/transcription';
import type { Engine } from './useVoice';

export type SttState = {
  config: SttConfig;
  /** Recognition services of the phone's apps (Google, Samsung…). */
  recognizers: Engine[];
  /** OpenRouter's transcription models; null until asked for. */
  models: TranscriptionModel[] | null;
  loadingModels: boolean;
  modelsError: string | null;
};

const EMPTY: SttConfig = { engine: '', cloudModel: '' };

/**
 * Who listens in the voice session (ADR 0026): the automatic choice of
 * before, one recognizer of the phone, or a transcription model on
 * OpenRouter with the phone as fallback. Saved on the native side at once.
 */
export function useStt() {
  const [state, setState] = useState<SttState>(() => ({
    config: EdjiAssistant?.getSttConfig() ?? EMPTY,
    recognizers: [],
    models: null,
    loadingModels: false,
    modelsError: null,
  }));

  useEffect(() => {
    EdjiAssistant?.speechRecognizers().then((recognizers) => setState((s) => ({ ...s, recognizers })));
  }, []);

  const save = useCallback((change: Partial<SttConfig>) => {
    setState((s) => {
      const config = { ...s.config, ...change };
      EdjiAssistant?.setSttConfig(config.engine, config.cloudModel);
      return { ...s, config };
    });
  }, []);

  const loadModels = useCallback(async () => {
    setState((s) => ({ ...s, loadingModels: true, modelsError: null }));
    try {
      const { openrouterKey } = await loadConnections();
      const res = await expoFetch(OPENROUTER_TRANSCRIPTION_MODELS_URL, openrouterKey ? { headers: { Authorization: `Bearer ${openrouterKey}` } } : {});
      if (!res.ok) throw new Error(`OpenRouter respondeu ${res.status}`);
      const models = transcriptionModels(await res.json());
      setState((s) => ({ ...s, models, loadingModels: false }));
    } catch (e) {
      setState((s) => ({ ...s, loadingModels: false, modelsError: e instanceof Error ? e.message : String(e) }));
    }
  }, []);

  return { state, save, loadModels };
}

export type Stt = ReturnType<typeof useStt>;

/** What "Ouvir" shows in the settings list. */
export function sttLabel(state: SttState): string {
  const { engine, cloudModel } = state.config;
  if (engine === STT_CLOUD_ENGINE) return cloudModel ? `Nuvem · ${cloudModel}` : 'Nuvem · escolha o modelo';
  if (!engine) return 'Automático';
  return state.recognizers.find((r) => r.name === engine)?.label ?? engine;
}
