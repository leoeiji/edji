import { useCallback, useEffect, useState } from 'react';
import { getDb } from '@/core/db';
import { onChanged } from '@/core/events';
import { oauthState, type OAuthState } from '@/core/mcp/login';
import { listServerTools, listServers, MCP_TOPIC, type McpServer, type McpTool } from '@/core/mcp/store';
import { ensureReady } from '@/core/runtime';

export type McpServerWithTools = McpServer & { tools: McpTool[]; oauth: OAuthState | null };

/** Every MCP server with its stored tools (ADR 0013), reloaded when one changes. `null` until loaded. */
export function useMcp(): { servers: McpServerWithTools[] | null; reload(): Promise<void> } {
  const [servers, setServers] = useState<McpServerWithTools[] | null>(null);

  const reload = useCallback(async () => {
    await ensureReady();
    const db = await getDb();
    const list = await listServers(db);
    setServers(await Promise.all(list.map(async (s) => ({ ...s, tools: await listServerTools(db, s.id), oauth: await oauthState(s.id) }))));
  }, []);

  useEffect(() => {
    reload();
    return onChanged(MCP_TOPIC, () => {
      reload();
    });
  }, [reload]);

  return { servers, reload };
}
