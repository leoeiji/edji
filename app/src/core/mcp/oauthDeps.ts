import { fetch as expoFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { Linking } from 'react-native';
import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { McpClientConfig, McpOAuthDeps, McpOAuthRecord } from './oauth';

const key = (serverId: string) => `mcp_oauth_${serverId}`;
const clientKey = (serverId: string) => `mcp_oauthclient_${serverId}`;

function native() {
  if (!EdjiAssistant) throw new Error('O login só funciona no app Android.');
  return EdjiAssistant;
}

/**
 * Real I/O for `oauth.ts` (ADR 0038): the Keystore-backed secure store, the
 * loopback listener the ChatGPT sign-in uses (ADR 0022: one listener at a
 * time) and the system browser.
 */
export const mcpOAuthDeps: McpOAuthDeps = {
  fetch: expoFetch as unknown as typeof globalThis.fetch,
  async load(serverId) {
    const raw = await SecureStore.getItemAsync(key(serverId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as McpOAuthRecord;
    } catch {
      return null;
    }
  },
  async save(serverId, record) {
    if (record) await SecureStore.setItemAsync(key(serverId), JSON.stringify(record));
    else await SecureStore.deleteItemAsync(key(serverId));
  },
  async loadClient(serverId) {
    const raw = await SecureStore.getItemAsync(clientKey(serverId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as McpClientConfig;
    } catch {
      return null;
    }
  },
  async saveClient(serverId, config) {
    if (config) await SecureStore.setItemAsync(clientKey(serverId), JSON.stringify(config));
    else await SecureStore.deleteItemAsync(clientKey(serverId));
  },
  pkce: () => {
    const { verifier, challenge, state } = native().chatgptPkce();
    return { verifier, challenge, state };
  },
  listen: () => native().chatgptListen(),
  awaitCallback: (timeoutMs) => native().chatgptAwaitCallback(timeoutMs),
  cancel: () => EdjiAssistant?.chatgptCancel(),
  openUrl: (url) => Linking.openURL(url),
  now: () => Date.now(),
};
