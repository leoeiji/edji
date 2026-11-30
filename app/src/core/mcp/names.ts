/** Model names are capped by the providers. */
const MAX_MODEL_NAME = 64;

/** `github` + `issue_write` → `mcp_github__issue_write`: the name the model sees, stored as the call's name. */
export function mcpModelName(serverId: string, tool: string): string {
  return `mcp_${serverId.replace(/[^a-z0-9-]/g, '-')}__${tool.replace(/[^A-Za-z0-9_-]/g, '_')}`.slice(0, MAX_MODEL_NAME);
}

/** `mcp_github__issue_write` → `{ serverId: 'github', tool: 'issue_write' }`, for labels. Null for other names. */
export function parseMcpName(name: string): { serverId: string; tool: string } | null {
  const m = /^mcp_([a-z0-9-]+)__(.+)$/.exec(name);
  return m ? { serverId: m[1], tool: m[2] } : null;
}

/** How an MCP call reads on the chat card and the voice chip: `MCP github · issue_write`. Null for other names. */
export function mcpToolLabel(name: string): string | null {
  const parsed = parseMcpName(name);
  return parsed ? `MCP ${parsed.serverId} · ${parsed.tool}` : null;
}
