import { fetch as expoFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { Linking } from 'react-native';
import { EdjiAssistant } from '../../modules/edji-assistant';
import type { ChatGptAuth, ChatGptDeps } from './chatgpt';

/** The ChatGPT credential record (one account), in the Keystore-backed secure store, never in `edji.db`. */
const AUTH_KEY = 'chatgpt_auth';
const MODEL_KEY = 'chatgpt_model';

function native() {
  if (!EdjiAssistant) throw new Error('Login do ChatGPT só funciona no app Android.');
  return EdjiAssistant;
}

/** Real I/O for `chatgpt.ts`: secure store, the loopback listener and the system browser. */
export const chatGptDeps: ChatGptDeps = {
  fetch: expoFetch as unknown as typeof globalThis.fetch,
  async load() {
    const raw = await SecureStore.getItemAsync(AUTH_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as ChatGptAuth;
    } catch {
      return null;
    }
  },
  async save(auth) {
    if (auth) await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(auth));
    else await SecureStore.deleteItemAsync(AUTH_KEY);
  },
  pkce: () => native().chatgptPkce(),
  listen: () => native().chatgptListen(),
  awaitCallback: (timeoutMs) => native().chatgptAwaitCallback(timeoutMs),
  cancel: () => EdjiAssistant?.chatgptCancel(),
  openUrl: (url) => Linking.openURL(url),
  now: () => Date.now(),
};

/** The model picked for the spike's test call. */
export async function loadChatGptModel(): Promise<string | null> {
  return (await SecureStore.getItemAsync(MODEL_KEY))?.trim() || null;
}

export function saveChatGptModel(model: string): Promise<void> {
  return SecureStore.setItemAsync(MODEL_KEY, model);
}
