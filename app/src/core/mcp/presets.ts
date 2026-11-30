/** A server the MCP screen offers ready to add (ADR 0013): name, URL and how to get a token. */
export type McpPreset = { id: string; name: string; url: string; tokenHint: string };

export const MCP_PRESETS: McpPreset[] = [
  {
    id: 'github',
    name: 'GitHub',
    // Only the issues toolset: fewer tools to choose from and to send to the model.
    url: 'https://api.githubcopilot.com/mcp/x/issues',
    tokenHint:
      'Crie um token fine-grained em github.com → Settings → Developer settings, só com o repositório que o Edji pode usar e a permissão Issues: leitura e escrita.',
  },
];
