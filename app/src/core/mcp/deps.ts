import { createMCPClient } from '@ai-sdk/mcp';
import { fetch as expoFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { toDiscovered, toToolResult, type CallContent, type ListedTool, type McpConnection } from './client';
import type { McpServer } from './store';

/** Pages of `tools/list` read at most: a server with more tools than that is cut. */
const MAX_LIST_PAGES = 10;

/** What MCP needs from outside (ADR 0013): the token store and the network. Injected in tests. */
export type McpDeps = {
  loadToken(serverId: string): Promise<string | null>;
  /** Empty removes the token. */
  saveToken(serverId: string, token: string): Promise<void>;
  connect(server: Pick<McpServer, 'url'>, token: string | null, signal?: AbortSignal): Promise<McpConnection>;
};

const tokenKey = (serverId: string) => `mcp_token_${serverId}`;

/**
 * A Streamable HTTP session with `@ai-sdk/mcp`, with Expo's fetch, which reads
 * streamed (`text/event-stream`) answers; React Native's fetch doesn't. Only
 * the token goes as a header: nothing about the person or the app.
 */
async function connect(server: Pick<McpServer, 'url'>, token: string | null, signal?: AbortSignal): Promise<McpConnection> {
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: server.url,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      fetch: expoFetch as unknown as typeof globalThis.fetch,
    },
    clientName: 'edji',
    ...(signal ? { initializationOptions: { signal } } : {}),
  });
  return {
    async listTools(listSignal) {
      const tools: ListedTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const r = await client.listTools({
          ...(cursor ? { params: { cursor } } : {}),
          ...(listSignal ? { options: { signal: listSignal } } : {}),
        });
        tools.push(...(r.tools as ListedTool[]));
        cursor = r.nextCursor;
        if (!cursor) break;
      }
      return toDiscovered(tools);
    },
    async callTool(name, args, callSignal) {
      const r = await client.callTool({ name, arguments: args, ...(callSignal ? { options: { signal: callSignal } } : {}) });
      return toToolResult(r as { content?: CallContent[]; isError?: boolean; toolResult?: unknown });
    },
    close: () => client.close(),
  };
}

export const DEFAULT_MCP_DEPS: McpDeps = {
  loadToken: async (serverId) => (await SecureStore.getItemAsync(tokenKey(serverId)))?.trim() || null,
  saveToken: async (serverId, token) => {
    const v = token.trim();
    if (v) await SecureStore.setItemAsync(tokenKey(serverId), v);
    else await SecureStore.deleteItemAsync(tokenKey(serverId));
  },
  connect,
};
