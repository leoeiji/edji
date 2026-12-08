import type { ToolResult } from '../plugin';
import type { DiscoveredTool } from './store';

/**
 * What the core needs from a live MCP session (ADR 0013). The real one wraps
 * `@ai-sdk/mcp` ([deps.ts]); tests pass a fake server.
 */
export type McpConnection = {
  listTools(signal?: AbortSignal): Promise<DiscoveredTool[]>;
  callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult>;
  close(): Promise<void>;
};

/** The longest tool reply kept: GitHub answers with whole JSON objects, and every reply goes back to the model. */
export const MAX_MCP_REPLY = 8000;

const CUT = '\n… (resposta cortada)';

/** The part of `@ai-sdk/mcp`'s client a session uses. */
export type RawMcpClient = {
  listTools(o: { params?: { cursor: string }; options?: { signal: AbortSignal } }): Promise<{ tools: unknown[]; nextCursor?: string }>;
  callTool(o: { name: string; arguments: Record<string, unknown>; options?: { signal: AbortSignal } }): Promise<unknown>;
  close(): Promise<void>;
};

/** Pages of `tools/list` read at most: a server with more tools than that is cut. */
export const MAX_LIST_PAGES = 10;

/**
 * A session over [client]. The tool list is read once per session before the
 * first call, even though turns take the tools from the store: the client
 * learns there which arguments go also as `Mcp-Param-*` headers
 * (`x-mcp-header` in the schema), and servers like GitHub's refuse a call
 * without them.
 */
export function wrapClient(client: RawMcpClient): McpConnection {
  let listed: Promise<DiscoveredTool[]> | null = null;
  async function readList(signal?: AbortSignal): Promise<DiscoveredTool[]> {
    const tools: ListedTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const r = await client.listTools({ ...(cursor ? { params: { cursor } } : {}), ...(signal ? { options: { signal } } : {}) });
      tools.push(...(r.tools as ListedTool[]));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return toDiscovered(tools);
  }
  return {
    listTools(signal) {
      listed = readList(signal);
      return listed;
    },
    async callTool(name, args, signal) {
      if (!listed) listed = readList(signal);
      try {
        await listed;
      } catch (e) {
        listed = null;
        throw e;
      }
      const r = await client.callTool({ name, arguments: args, ...(signal ? { options: { signal } } : {}) });
      return toToolResult(r as { content?: CallContent[]; isError?: boolean; toolResult?: unknown });
    },
    close: () => client.close(),
  };
}

/** A tool as `tools/list` returns it. */
export type ListedTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: { title?: string; readOnlyHint?: boolean; destructiveHint?: boolean };
};

/** `tools/list` entries as the store keeps them. */
export function toDiscovered(tools: ListedTool[]): DiscoveredTool[] {
  return tools.map((t) => ({
    name: t.name,
    title: t.title ?? t.annotations?.title ?? null,
    description: (t.description ?? '').trim(),
    parameters: {
      type: 'object',
      properties: {},
      ...t.inputSchema,
    } as DiscoveredTool['parameters'],
    readOnly: t.annotations?.readOnlyHint ?? null,
    destructive: t.annotations?.destructiveHint ?? null,
  }));
}

/** A `tools/call` result's content, in the shapes MCP defines. */
export type CallContent = { type: string; text?: string; resource?: { uri?: string; text?: string } };

/**
 * A `tools/call` result as the short reply the model and the card get: the
 * text blocks joined, other blocks as a note, cut at [MAX_MCP_REPLY].
 * `isError` from the server is a failed call, its text the reason.
 */
export function toToolResult(result: { content?: CallContent[]; isError?: boolean; toolResult?: unknown }): ToolResult {
  const blocks = result.content ?? (result.toolResult !== undefined ? [{ type: 'text', text: JSON.stringify(result.toolResult) }] : []);
  const text = blocks
    .map((b) => {
      if (b.type === 'text') return b.text ?? '';
      if (b.type === 'resource') return b.resource?.text ?? `[recurso ${b.resource?.uri ?? ''}]`;
      if (b.type === 'image') return '[imagem]';
      if (b.type === 'audio') return '[áudio]';
      return `[${b.type}]`;
    })
    .join('\n')
    .trim();
  const reply = text.length > MAX_MCP_REPLY ? text.slice(0, MAX_MCP_REPLY - CUT.length) + CUT : text;
  if (result.isError) return { ok: false, reply: reply || 'O servidor recusou o pedido.' };
  return { ok: true, reply: reply || 'Feito.' };
}

/** The longest server reason kept in an error: enough to tell what broke, short enough for a card. */
const MAX_ERROR_DETAIL = 200;

/**
 * A short Portuguese reason a connection or call failed. Known HTTP statuses
 * get a fixed sentence; anything else names the server and adds its short
 * reason (first line, cut), so the person and the model can tell what broke.
 * Tokens are masked, in case a server echoes one.
 */
export function describeMcpError(error: unknown, serverName: string): string {
  const status = httpStatus(error);
  if (status === 401 || status === 403) return `O token do ${serverName} não funcionou. Confira na tela MCP.`;
  if (status === 404) return `O ${serverName} não respondeu nesse endereço. Confira a URL na tela MCP.`;
  if (status === 429) return `O ${serverName} pediu uma pausa. Tente de novo em instantes.`;
  const detail = errorDetail(error);
  return detail ? `Não consegui falar com o ${serverName}: ${detail}` : `Não consegui falar com o ${serverName}.`;
}

function errorDetail(error: unknown): string | null {
  const message = error && typeof error === 'object' ? (error as { message?: unknown }).message : undefined;
  if (typeof message !== 'string') return null;
  const line = message
    .split('\n')[0]
    .replace(/^MCP HTTP Transport Error:\s*/i, '')
    .replace(/\b(Bearer\s+\S+|github_pat_\w+|gh[pousr]_\w+)/gi, '…')
    .trim();
  if (!line) return null;
  return line.length > MAX_ERROR_DETAIL ? `${line.slice(0, MAX_ERROR_DETAIL - 1)}…` : line;
}

/** Whether the server answered 401: it wants a login (ADR 0038). */
export function isUnauthorized(error: unknown): boolean {
  return httpStatus(error) === 401;
}

function httpStatus(error: unknown, depth = 0): number | undefined {
  if (!error || typeof error !== 'object' || depth > 4) return undefined;
  const e = error as { status?: unknown; statusCode?: unknown; message?: unknown; cause?: unknown };
  for (const v of [e.status, e.statusCode]) if (typeof v === 'number') return v;
  const m = typeof e.message === 'string' ? /\b(401|403|404|429)\b/.exec(e.message) : null;
  if (m) return Number(m[1]);
  return httpStatus(e.cause, depth + 1);
}
