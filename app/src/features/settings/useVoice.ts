import { useCallback, useEffect, useState } from 'react';
import { fetch as expoFetch } from 'expo/fetch';
import { EdjiAssistant, type SpeechConfig } from '../../../modules/edji-assistant';
import { loadConnections } from '@/agent/settings';
import { CLOUD_ENGINE, OPENROUTER_SPEECH_MODELS_URL, SAMPLE_TEXT, speechModels, synthesize, type SpeechModel } from '@/core/speech';
import { saveSpeechAudio } from '@/core/speechFiles';

export type Engine = { name: string; label: string };

export type VoiceState = {
  config: SpeechConfig;
  engines: Engine[];
  /** OpenRouter's speech models; null until asked for. */
  models: SpeechModel[] | null;
  loadingModels: boolean;
  modelsError: string | null;
  previewing: boolean;
  /** What happened on the last "Ouvir exemplo", when it didn't just play. */
  previewNote: string | null;
};

const EMPTY: SpeechConfig = { engine: '', fallback: '', cloudModel: '', cloudVoice: '' };

/**
 * The voice of the `speak` action (ADR 0024): a device engine, or a cloud
 * model and voice on OpenRouter with a device engine as fallback. Saved on
 * the native side at once, because it speaks with the app closed.
 */
export function useVoice() {
  const [state, setState] = useState<VoiceState>(() => ({
    config: EdjiAssistant?.getSpeechConfig() ?? EMPTY,
    engines: [],
    models: null,
    loadingModels: false,
    modelsError: null,
    previewing: false,
    previewNote: null,
  }));

  useEffect(() => {
    EdjiAssistant?.speechEngines().then((engines) => setState((s) => ({ ...s, engines })));
  }, []);

  const save = useCallback((change: Partial<SpeechConfig>) => {
    setState((s) => {
      const config = { ...s.config, ...change };
      EdjiAssistant?.setSpeechConfig(config.engine, config.fallback, config.cloudModel, config.cloudVoice);
      return { ...s, config, previewNote: null };
    });
  }, []);

  const loadModels = useCallback(async () => {
    setState((s) => ({ ...s, loadingModels: true, modelsError: null }));
    try {
      const { openrouterKey } = await loadConnections();
      const res = await expoFetch(OPENROUTER_SPEECH_MODELS_URL, openrouterKey ? { headers: { Authorization: `Bearer ${openrouterKey}` } } : {});
      if (!res.ok) throw new Error(`OpenRouter respondeu ${res.status}`);
      const models = speechModels(await res.json());
      setState((s) => ({ ...s, models, loadingModels: false }));
    } catch (e) {
      setState((s) => ({ ...s, loadingModels: false, modelsError: e instanceof Error ? e.message : String(e) }));
    }
  }, []);

  const preview = useCallback(async () => {
    if (!EdjiAssistant) return;
    const { config } = state;
    setState((s) => ({ ...s, previewing: true, previewNote: null }));
    let note: string | null = null;
    if (config.engine === CLOUD_ENGINE) {
      const { openrouterKey } = await loadConnections();
      const deps = { fetch: expoFetch as unknown as typeof globalThis.fetch, key: openrouterKey, save: saveSpeechAudio, timeoutMs: 15_000 };
      const r = await synthesize(deps, config.cloudModel, config.cloudVoice, SAMPLE_TEXT);
      if (!r.ok) note = r.reason;
      else if (!(await EdjiAssistant.previewSpeechFile(r.uri))) note = 'O áudio não tocou';
    } else {
      const detail = await EdjiAssistant.previewSpeech(config.engine, SAMPLE_TEXT);
      if (detail !== 'Falou') note = detail;
    }
    setState((s) => ({ ...s, previewing: false, previewNote: note }));
  }, [state]);

  return { state, save, loadModels, preview };
}

export type Voice = ReturnType<typeof useVoice>;
