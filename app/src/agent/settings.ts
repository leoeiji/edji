import * as SecureStore from 'expo-secure-store';
import { NO_CONNECTIONS, type Connections } from './providers';

/**
 * Model settings (ADR 0022), in the Android Keystore-backed secure store,
 * never in `edji.db`. `connections` says which providers are connected;
 * `model` runs the conversation and `lightModel` the quick tasks around it
 * (titles, memory extraction), each named `<provider>:<id>`.
 */
export type ModelSettings = { connections: Connections; model: string | null; lightModel: string | null };

const OPENROUTER_KEY = 'openrouter_api_key';
const CHATGPT_AUTH = 'chatgpt_auth';
const LOCAL_URL = 'local_base_url';
const LOCAL_KEY = 'local_api_key';
const MODEL = 'agent_model';
const LIGHT_MODEL = 'agent_light_model';
/** Before providers: OpenRouter ids without a prefix, still read when the new keys are empty. */
const LEGACY_MODEL = 'openrouter_model';
const LEGACY_LIGHT_MODEL = 'openrouter_light_model';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';

export async function loadConnections(): Promise<Connections> {
  const [openrouterKey, chatgpt, localUrl, localKey] = await Promise.all([
    SecureStore.getItemAsync(OPENROUTER_KEY),
    SecureStore.getItemAsync(CHATGPT_AUTH),
    SecureStore.getItemAsync(LOCAL_URL),
    SecureStore.getItemAsync(LOCAL_KEY),
  ]);
  return { ...NO_CONNECTIONS, openrouterKey: clean(openrouterKey), chatgpt: hasPlan(chatgpt), localUrl: clean(localUrl), localKey: clean(localKey) };
}

export async function loadModelSettings(): Promise<ModelSettings> {
  const [connections, model, lightModel, legacyModel, legacyLight] = await Promise.all([
    loadConnections(),
    SecureStore.getItemAsync(MODEL),
    SecureStore.getItemAsync(LIGHT_MODEL),
    SecureStore.getItemAsync(LEGACY_MODEL),
    SecureStore.getItemAsync(LEGACY_LIGHT_MODEL),
  ]);
  return { connections, model: clean(model) ?? legacy(legacyModel), lightModel: clean(lightModel) ?? legacy(legacyLight) };
}

/** Saves the OpenRouter key; an empty value removes it, disconnecting OpenRouter. */
export function saveApiKey(value: string): Promise<void> {
  return save(OPENROUTER_KEY, value);
}

/** Saves the local server's address and optional key; an empty address disconnects it. */
export async function saveLocalServer(url: string, key: string): Promise<void> {
  await save(LOCAL_URL, url);
  await save(LOCAL_KEY, clean(url) ? key : '');
}

export function saveModel(ref: string): Promise<void> {
  return save(MODEL, ref);
}

/** Saves the light model; empty turns the quick tasks off (titles then come from the first words, offline). */
export async function saveLightModel(ref: string): Promise<void> {
  await save(LIGHT_MODEL, ref);
  // Without this, the old OpenRouter id would come back as the fallback.
  if (!clean(ref)) await SecureStore.deleteItemAsync(LEGACY_LIGHT_MODEL);
}

function save(key: string, value: string): Promise<void> {
  const v = clean(value);
  return v ? SecureStore.setItemAsync(key, v) : SecureStore.deleteItemAsync(key);
}

function clean(value: string | null): string | null {
  const v = value?.trim();
  return v ? v : null;
}

function legacy(value: string | null): string | null {
  const v = clean(value);
  return v ? `openrouter:${v}` : null;
}

function hasPlan(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const scopes = (JSON.parse(raw) as { scopes?: unknown }).scopes;
    return Array.isArray(scopes) && scopes.includes(PLAN_SCOPE);
  } catch {
    return false;
  }
}
