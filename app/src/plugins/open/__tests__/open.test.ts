import type { PluginContext } from '@/core/plugin';
import { applyMigrations } from '@/core/db';
import { openTestDb } from '@/testing/nodeSqlite';
import { OPEN_MIGRATIONS, placeKey } from '../places';
import { OPEN_REPLIES, openTools, routeUris, searchUrl, webUrl, type OpenBackend } from '../tools';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

async function setup(results: Array<'opened' | 'no_app' | 'blocked' | null> = ['opened']) {
  const db = await openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db as never, 'open', OPEN_MIGRATIONS);
  const calls: Array<[string, string | null]> = [];
  const queue = [...results];
  const backend: OpenBackend = { open: (uri, pkg) => (calls.push([uri, pkg]), queue.length > 1 ? queue.shift()! : queue[0]) };
  const ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] } as unknown as PluginContext;
  const tool = (name: string) => openTools(backend).find((t) => t.name === name)!;
  return { calls, ctx, tool };
}

describe('places', () => {
  it('joins the names people use for one place', () => {
    expect(placeKey('Trabalho')).toBe('trabalho');
    expect(placeKey('o trabalho')).toBe('trabalho');
    expect(placeKey('meu trampo')).toBe('trabalho');
    expect(placeKey('Minha Casa')).toBe('casa');
    expect(placeKey('Escritório')).toBe('trabalho');
  });
});

describe('links', () => {
  it('only lets https links without credentials out', () => {
    expect(webUrl('https://gsuplementos.com.br/')).not.toBeNull();
    for (const bad of ['http://x.com', 'intent://x#Intent;end', 'file:///etc/passwd', 'javascript:alert(1)', 'https://a:b@x.com', 'nope'])
      expect(webUrl(bad)).toBeNull();
  });

  it('opens a link and tells when it could not', async () => {
    const { tool, ctx, calls } = await setup();
    expect((await tool('open.url').run({ url: 'https://example.com/x' }, ctx)).ok).toBe(true);
    expect(calls[0]).toEqual(['https://example.com/x', null]);
    expect((await tool('open.url').run({ url: 'file:///x' }, ctx)).reply).toBe(OPEN_REPLIES.badUrl);
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['blocked', OPEN_REPLIES.blocked],
    ['no_app', OPEN_REPLIES.noApp],
    [null, OPEN_REPLIES.unavailable],
  ] as const)('never says it opened when the device says %s', async (result, reply) => {
    const { tool, ctx } = await setup([result]);
    const r = await tool('open.url').run({ url: 'https://example.com' }, ctx);
    expect(r).toEqual({ ok: false, reply });
  });

  it('builds a search on the store site', async () => {
    expect(searchUrl('maltodextrina', 'https://www.gsuplementos.com.br/loja')).toBe(
      'https://www.google.com/search?q=maltodextrina%20site%3Awww.gsuplementos.com.br',
    );
    const { tool, ctx, calls } = await setup();
    const r = await tool('open.search').run({ query: 'maltodextrina', site: 'gsuplementos.com.br' }, ctx);
    expect(r.ok).toBe(true);
    expect(calls[0][0]).toContain('q=maltodextrina%20site%3Agsuplementos.com.br');
    expect((await tool('open.search').run({ query: ' ' }, ctx)).reply).toBe(OPEN_REPLIES.noQuery);
  });
});

describe('navigate', () => {
  it('asks for the address when "trabalho" is not saved, then goes there once it is', async () => {
    const { tool, ctx, calls } = await setup();
    const first = await tool('open.navigate').run({ destination: 'trabalho' }, ctx);
    expect(first.ok).toBe(false);
    expect(first.reply).toContain('open__save_place');
    expect(calls).toHaveLength(0);

    await tool('open.save_place').run({ name: 'Trabalho', address: 'Av. Paulista, 1000, São Paulo' }, ctx);
    const r = await tool('open.navigate').run({ destination: 'o trampo' }, ctx);
    expect(r.ok).toBe(true);
    expect(calls[0]).toEqual([routeUris('Av. Paulista, 1000, São Paulo', 'driving').nav, 'com.google.android.apps.maps']);
    expect(calls[0][0]).toBe('google.navigation:q=Av.%20Paulista%2C%201000%2C%20S%C3%A3o%20Paulo&mode=d');
  });

  it('takes any address, and falls back to the web route when Maps is missing', async () => {
    const { tool, ctx, calls } = await setup(['no_app', 'opened']);
    const r = await tool('open.navigate').run({ destination: 'Parque Ibirapuera', mode: 'walking' }, ctx);
    expect(r.ok).toBe(true);
    expect(calls.map((c) => c[0])).toEqual([routeUris('Parque Ibirapuera', 'walking').nav, routeUris('Parque Ibirapuera', 'walking').web]);
    expect(calls[1][0]).toContain('travelmode=walking');
  });

  it('lists, replaces and deletes places', async () => {
    const { tool, ctx } = await setup();
    await tool('open.save_place').run({ name: 'casa', address: 'Rua A, 1' }, ctx);
    await tool('open.save_place').run({ name: 'Casa', address: 'Rua B, 2' }, ctx);
    expect((await tool('open.places').run({}, ctx)).reply).toBe('Casa: Rua B, 2');
    expect((await tool('open.delete_place').run({ name: 'minha casa' }, ctx)).ok).toBe(true);
    expect((await tool('open.places').run({}, ctx)).reply).toBe('Nenhum lugar guardado ainda.');
  });
});
