import { ElicitationRequestSchema, createMCPClient } from '@ai-sdk/mcp';
import { fetch as expoFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { askElicitation } from './elicitation';
import { wrapClient, type McpConnection, type RawMcpClient } from './client';
import { oauthAccessToken, type McpOAuthDeps } from './oauth';
import { mcpOAuthDeps } from './oauthDeps';
import type { McpServer } from './store';

/** What MCP needs from outside (ADR 0013): the token store and the network. Injected in tests. */
export type McpDeps = {
  loadToken(serverId: string): Promise<string | null>;
  /** Empty removes the token. */
  saveToken(serverId: string, token: string): Promise<void>;
  connect(server: Pick<McpServer, 'url'> & { name?: string }, token: string | null, signal?: AbortSignal): Promise<McpConnection>;
  /** OAuth sign-in (ADR 0038). A server with OAuth gets its token from here, refreshed, before `loadToken`'s. */
  oauth?: McpOAuthDeps;
};

const tokenKey = (serverId: string) => `mcp_token_${serverId}`;

/**
 * A Streamable HTTP session with `@ai-sdk/mcp`, with Expo's fetch, which reads
 * streamed (`text/event-stream`) answers; React Native's fetch doesn't. The
 * headers carry only the token and the call's arguments the server asks for
 * (`Mcp-Param-*`): nothing about the person or the app.
 */
async function connect(server: Pick<McpServer, 'url'> & { name?: string }, token: string | null, signal?: AbortSignal): Promise<McpConnection> {
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: server.url,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      fetch: expoFetch as unknown as typeof globalThis.fetch,
    },
    clientName: 'edji',
    // Form elicitation (ADR 0039): servers like Google's Gmail withhold content until the client can ask the person.
    capabilities: { elicitation: { form: {} } },
    ...(signal ? { initializationOptions: { signal } } : {}),
  });
  client.onElicitationRequest(ElicitationRequestSchema, async (req) => {
    const r = await askElicitation(server.name ?? new URL(server.url).host, req.params.message, req.params.requestedSchema);
    return r.content ? { action: r.action, content: r.content } : { action: r.action };
  });
  return wrapClient(client as unknown as RawMcpClient);
}

export const DEFAULT_MCP_DEPS: McpDeps = {
  oauth: mcpOAuthDeps,
  loadToken: async (serverId) => {
    // An OAuth record wins; a dead one (needs a new login) gives no token, never an old pasted one.
    if (await mcpOAuthDeps.load(serverId)) return oauthAccessToken(serverId, mcpOAuthDeps);
    return (await SecureStore.getItemAsync(tokenKey(serverId)))?.trim() || null;
  },
  saveToken: async (serverId, token) => {
    const v = token.trim();
    if (v) await SecureStore.setItemAsync(tokenKey(serverId), v);
    else await SecureStore.deleteItemAsync(tokenKey(serverId));
  },
  connect,
};
