import type { SQLiteDatabase } from 'expo-sqlite';
import { NO_HOOKS, type HookDispatcher } from '@/agent/hooks';
import { openTestDb } from '@/testing/nodeSqlite';
import { applyMigrations } from '../../db';
import { toolLabel, validatePlugins } from '../../registry';
import type { Plugin } from '../../plugin';
import { MAX_MCP_REPLY, describeMcpError, toDiscovered, toToolResult, wrapClient, type McpConnection, type RawMcpClient } from '../client';
import type { McpDeps } from '../deps';
import { mcpModelName, parseMcpName } from '../names';
import {
  MCP_MIGRATIONS,
  MCP_SCHEMA_ID,
  addServer,
  listServerTools,
  offeredTools,
  serverSlug,
  setServerEnabled,
  setToolAccess,
  syncTools,
  updateServer,
  validateServer,
  type DiscoveredTool,
} from '../store';
import { NEEDS_CHAT, closeMcpSessions, deleteServer, mcpTools, refreshServerTools } from '../tools';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('@ai-sdk/mcp', () => ({ createMCPClient: jest.fn() }));
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

const schema = { type: 'object' as const, properties: { title: { type: 'string' as const } } };
const tool = (name: string, extra: Partial<DiscoveredTool> = {}): DiscoveredTool => ({
  name,
  title: null,
  description: `Faz ${name}.`,
  parameters: schema,
  readOnly: null,
  destructive: null,
  ...extra,
});

/** A fake server: what it lists, what each call returns, and what it was asked. */
function fakeDeps(opts: { tools?: DiscoveredTool[]; connectError?: unknown; callError?: unknown } = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const tokens = new Map<string, string>();
  let connects = 0;
  const connection: McpConnection = {
    listTools: async () => opts.tools ?? [],
    callTool: async (name, args) => {
      if (opts.callError) throw opts.callError;
      calls.push({ name, args });
      return { ok: true, reply: `feito: ${name}` };
    },
    close: async () => {},
  };
  const deps: McpDeps = {
    loadToken: async (id) => tokens.get(id) ?? null,
    saveToken: async (id, token) => {
      if (token) tokens.set(id, token);
      else tokens.delete(id);
    },
    connect: async () => {
      connects++;
      if (opts.connectError) throw opts.connectError;
      return connection;
    },
  };
  return { deps, calls, tokens, connects: () => connects };
}

let db: SQLiteDatabase;
beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, MCP_SCHEMA_ID, MCP_MIGRATIONS);
});
afterEach(() => closeMcpSessions());

const github = () => addServer(db, { name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/x/issues' });

describe('MCP servers', () => {
  it('names a server by the slug of its name, numbered when taken', async () => {
    expect(serverSlug('GitHub Ação')).toBe('github-acao');
    expect((await github()).id).toBe('github');
    expect((await github()).id).toBe('github-2');
  });

  it('accepts only https addresses', () => {
    expect(validateServer({ name: 'GitHub', url: 'http://exemplo.com/mcp' })).toBe('Use um endereço https.');
    expect(validateServer({ name: 'GitHub', url: 'não é url' })).toBe('O endereço não parece uma URL.');
    expect(validateServer({ name: ' ', url: 'https://exemplo.com' })).toBe('Dê um nome ao servidor.');
    expect(validateServer({ name: 'GitHub', url: 'https://exemplo.com/mcp' })).toBeNull();
  });
});

describe('tool list', () => {
  it('brings new tools in off, keeps the access of known ones and drops the ones that left', async () => {
    const s = await github();
    await syncTools(db, s.id, [tool('issue_read'), tool('issue_write')]);
    await setToolAccess(db, s.id, 'issue_write', 'ask');
    await syncTools(db, s.id, [tool('issue_write', { description: 'Nova descrição.' }), tool('add_comment')]);
    const tools = await listServerTools(db, s.id);
    expect(tools.map((t) => [t.name, t.access, t.description])).toEqual([
      ['add_comment', 'off', 'Faz add_comment.'],
      ['issue_write', 'ask', 'Nova descrição.'],
    ]);
  });

  it('offers only tools not off, of servers that are on', async () => {
    const s = await github();
    await syncTools(db, s.id, [tool('issue_read'), tool('issue_write'), tool('delete_repo')]);
    await setToolAccess(db, s.id, 'issue_read', 'allow');
    await setToolAccess(db, s.id, 'issue_write', 'ask');
    expect((await offeredTools(db)).map((o) => o.tool.name)).toEqual(['issue_read', 'issue_write']);
    await setServerEnabled(db, s.id, false);
    expect(await offeredTools(db)).toEqual([]);
  });

  it('reads the list from the server on refresh, and stores why it failed', async () => {
    const s = await github();
    const ok = fakeDeps({ tools: [tool('issue_read', { readOnly: true })] });
    expect(await refreshServerTools(db, s.id, { deps: ok.deps, now: () => 1000 })).toBeNull();
    expect(await listServerTools(db, s.id)).toEqual([expect.objectContaining({ name: 'issue_read', readOnly: true, access: 'off' })]);

    await closeMcpSessions();
    const denied = fakeDeps({ connectError: Object.assign(new Error('HTTP 401 Unauthorized'), {}) });
    expect(await refreshServerTools(db, s.id, { deps: denied.deps })).toBe('O token do GitHub não funcionou. Confira na tela MCP.');
    // The old list stays: a failed refresh never wipes the person's choices.
    expect(await listServerTools(db, s.id)).toHaveLength(1);
  });

  it('turns every tool off when the server moves to another URL, but not on a rename', async () => {
    const s = await github();
    await syncTools(db, s.id, [tool('issue_write')]);
    await setToolAccess(db, s.id, 'issue_write', 'allow');
    await updateServer(db, s.id, { name: 'GitHub do Edji', url: s.url });
    expect((await listServerTools(db, s.id))[0].access).toBe('allow');
    await updateServer(db, s.id, { name: 'GitHub do Edji', url: 'https://outro.exemplo.com/mcp' });
    expect((await listServerTools(db, s.id))[0].access).toBe('off');
  });

  it('deletes the server with its tools and token', async () => {
    const s = await github();
    const fake = fakeDeps();
    await fake.deps.saveToken(s.id, 'ghp_teste');
    await syncTools(db, s.id, [tool('issue_read')]);
    await deleteServer(db, s.id, fake.deps);
    expect(await listServerTools(db, s.id)).toEqual([]);
    expect(fake.tokens.has(s.id)).toBe(false);
  });
});

describe('MCP tools in a turn', () => {
  async function withTools(access: Record<string, 'off' | 'ask' | 'allow'>) {
    const s = await github();
    await syncTools(db, s.id, Object.keys(access).map((n) => tool(n)));
    for (const [n, a] of Object.entries(access)) await setToolAccess(db, s.id, n, a);
    return s;
  }

  it('offers tools by their model name, and only `ask` ones wait for approval', async () => {
    await withTools({ issue_read: 'allow', issue_write: 'ask', delete_repo: 'off' });
    const fake = fakeDeps();
    const tools = await mcpTools(db, { approvals: true, deps: fake.deps });
    expect(tools.map((t) => [t.name, t.modelName, t.needsApproval ?? false])).toEqual([
      ['mcp_github__issue_read', 'mcp_github__issue_read', false],
      ['mcp_github__issue_write', 'mcp_github__issue_write', true],
    ]);
    expect(tools[0].description).toBe('[GitHub, via MCP] Faz issue_read.');
    // Listing the tools for a turn never touches the network.
    expect(fake.connects()).toBe(0);
  });

  it('calls the server with the model input, opening one session for the turn', async () => {
    await withTools({ issue_read: 'allow', issue_write: 'allow' });
    const fake = fakeDeps();
    const [read, write] = await mcpTools(db, { approvals: true, deps: fake.deps });
    expect(await read.execute({ title: 'x' }, { callId: 'c1', origin: { source: 'chat' } })).toEqual({ ok: true, reply: 'feito: issue_read' });
    await write.execute({ title: 'y' }, { callId: 'c2', origin: { source: 'chat' } });
    expect(fake.calls).toEqual([
      { name: 'issue_read', args: { title: 'x' } },
      { name: 'issue_write', args: { title: 'y' } },
    ]);
    expect(fake.connects()).toBe(1);
  });

  it('refuses `ask` tools where nobody can approve (unsaved voice), without calling the server', async () => {
    await withTools({ issue_write: 'ask' });
    const fake = fakeDeps();
    const [write] = await mcpTools(db, { approvals: false, deps: fake.deps });
    expect(write.needsApproval).toBeUndefined();
    expect(await write.execute({ title: 'y' }, { callId: 'c1', origin: { source: 'voice' } })).toEqual({ ok: false, reply: NEEDS_CHAT });
    expect(fake.calls).toEqual([]);
  });

  it('turns a server that is down into a short failed reply', async () => {
    await withTools({ issue_read: 'allow' });
    const fake = fakeDeps({ connectError: new TypeError('Network request failed') });
    const [read] = await mcpTools(db, { approvals: true, deps: fake.deps });
    expect(await read.execute({}, { callId: 'c1', origin: { source: 'chat' } })).toEqual({ ok: false, reply: 'Não consegui falar com o GitHub: Network request failed' });
  });

  it('goes through the plugin hooks: a veto stops the call', async () => {
    await withTools({ issue_write: 'allow' });
    const fake = fakeDeps();
    const seen: string[] = [];
    const hooks = {
      ...NO_HOOKS,
      toolBefore: async (e: { name: string }) => {
        seen.push(e.name);
        return { veto: 'Bloqueado pelo plugin.' };
      },
      emit: () => {},
    } as unknown as HookDispatcher;
    const [write] = await mcpTools(db, { approvals: true, hooks, deps: fake.deps });
    expect(await write.execute({ title: 'y' }, { callId: 'c1', origin: { source: 'chat' } })).toEqual({ ok: false, reply: 'Bloqueado pelo plugin.' });
    expect(seen).toEqual(['mcp_github__issue_write']);
    expect(fake.calls).toEqual([]);
  });
});

describe('MCP names and replies', () => {
  it('builds names providers accept and reads them back for labels', () => {
    expect(mcpModelName('github', 'issue.write-v2')).toBe('mcp_github__issue_write-v2');
    expect(mcpModelName('github', 'x'.repeat(100))).toHaveLength(64);
    expect(parseMcpName('mcp_github__issue_write')).toEqual({ serverId: 'github', tool: 'issue_write' });
    expect(parseMcpName('finance.add')).toBeNull();
    expect(toolLabel([], 'mcp_github__issue_write')).toBe('MCP github · issue_write');
  });

  it('keeps plugins from taking a name MCP tools use', () => {
    const plugin = (id: string) => ({ id, name: id, version: '1', enabledByDefault: true }) as Plugin;
    expect(() => validatePlugins([plugin('mcp')])).toThrow('reserved');
    expect(() => validatePlugins([plugin('mcp_github')])).toThrow('reserved');
  });

  it('joins text blocks, notes the others and cuts long replies', () => {
    expect(toToolResult({ content: [{ type: 'text', text: 'Issue #3' }, { type: 'image' }] })).toEqual({ ok: true, reply: 'Issue #3\n[imagem]' });
    expect(toToolResult({ content: [{ type: 'text', text: 'Repositório não encontrado' }], isError: true })).toEqual({
      ok: false,
      reply: 'Repositório não encontrado',
    });
    expect(toToolResult({ content: [] })).toEqual({ ok: true, reply: 'Feito.' });
    const long = toToolResult({ content: [{ type: 'text', text: 'a'.repeat(MAX_MCP_REPLY * 2) }] });
    expect(long.reply).toHaveLength(MAX_MCP_REPLY);
    expect(long.reply.endsWith('(resposta cortada)')).toBe(true);
  });

  it('reads tools/list entries with their hints and title', () => {
    const [t] = toDiscovered([
      { name: 'issue_read', inputSchema: { type: 'object', properties: { n: { type: 'number' } } }, annotations: { title: 'Ler issue', readOnlyHint: true } },
    ]);
    expect(t).toEqual({
      name: 'issue_read',
      title: 'Ler issue',
      description: '',
      parameters: { type: 'object', properties: { n: { type: 'number' } } },
      readOnly: true,
      destructive: null,
    });
  });

  it('names the reason of a failure, short and without the token', () => {
    expect(describeMcpError(new Error('HTTP 403: token ghp_segredo inválido'), 'GitHub')).toBe('O token do GitHub não funcionou. Confira na tela MCP.');
    expect(describeMcpError({ status: 429 }, 'GitHub')).toBe('O GitHub pediu uma pausa. Tente de novo em instantes.');
    expect(describeMcpError(new Error('header mismatch: missing Mcp-Param-owner header for parameter "owner"'), 'GitHub')).toBe(
      'Não consegui falar com o GitHub: header mismatch: missing Mcp-Param-owner header for parameter "owner"',
    );
    const leaky = describeMcpError(new Error('MCP HTTP Transport Error: falhou com Bearer github_pat_11ABC e ghp_xyz\ncorpo inteiro'), 'GitHub');
    expect(leaky).toBe('Não consegui falar com o GitHub: falhou com … e …');
    expect(describeMcpError(new Error('x'.repeat(500)), 'GitHub').length).toBeLessThan(260);
    expect(describeMcpError(null, 'GitHub')).toBe('Não consegui falar com o GitHub.');
  });

  it('reads the tool list once per session before the first call, so the client knows the Mcp-Param headers', async () => {
    const log: string[] = [];
    const raw: RawMcpClient = {
      listTools: async (o) => {
        log.push(`list ${o.params?.cursor ?? ''}`.trim());
        return o.params?.cursor ? { tools: [] } : { tools: [{ name: 'list_issues', inputSchema: {} }], nextCursor: 'p2' };
      },
      callTool: async (o) => {
        log.push(`call ${o.name}`);
        return { content: [{ type: 'text', text: 'ok' }] };
      },
      close: async () => {},
    };
    const session = wrapClient(raw);
    expect(await session.callTool('list_issues', { owner: 'leoeiji' })).toEqual({ ok: true, reply: 'ok' });
    await session.callTool('list_issues', { owner: 'leoeiji' });
    expect(log).toEqual(['list', 'list p2', 'call list_issues', 'call list_issues']);
  });

  it('tries the list again on the next call when it failed', async () => {
    let fail = true;
    const calls: string[] = [];
    const session = wrapClient({
      listTools: async () => {
        if (fail) throw new Error('caiu');
        return { tools: [] };
      },
      callTool: async (o) => {
        calls.push(o.name);
        return { content: [] };
      },
      close: async () => {},
    });
    await expect(session.callTool('a', {})).rejects.toThrow('caiu');
    fail = false;
    await session.callTool('a', {});
    expect(calls).toEqual(['a']);
  });
});
