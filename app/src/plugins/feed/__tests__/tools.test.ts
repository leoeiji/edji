import type { PluginContext, Tool } from '@/core/plugin';
import { validatePlugins } from '@/core/registry';
import { feedPlugin } from '..';
import type { Fetch } from '../sources';
import { feedTools } from '../tools';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('../FeedView', () => ({ FeedView: () => null }));

const NOW = new Date(2026, 11, 6, 9, 0).getTime();

function fakeCtx(existing: { id: number } | null = null) {
  const db = {
    runAsync: jest.fn(async (..._args: unknown[]) => ({ changes: 1, lastInsertRowId: 9 })),
    getAllAsync: jest.fn(async (..._args: unknown[]) => [] as unknown[]),
    getFirstAsync: jest.fn(async (..._args: unknown[]) => existing as unknown),
  };
  return { db, notifyChanged: jest.fn(), enabledTools: async () => [] } as unknown as PluginContext & { db: typeof db; notifyChanged: jest.Mock };
}

const pages: Record<string, string> = {};
const fakeFetch: Fetch = async (url) => {
  const hit = Object.keys(pages).find((k) => url.startsWith(k));
  return hit ? { ok: true, status: 200, text: async () => pages[hit] } : { ok: false, status: 404, text: async () => '' };
};
const tools = Object.fromEntries(feedTools(fakeFetch, () => NOW).map((t) => [t.name, t])) as Record<string, Tool>;

const post = { topic: 'Mercado', title: 'PETR4 sobe 3%', summary: 'Fechou a R$ 38,20.', blocks: [{ kind: 'text', text: 'Texto.' }] };

describe('feed tools', () => {
  it('passes the plugin checks; the sources are web tools, never local reads or routine actions', () => {
    expect(() => validatePlugins([feedPlugin])).not.toThrow();
    const web = Object.values(tools).filter((t) => t.web).map((t) => t.name);
    expect(web).toEqual(['feed.weather', 'feed.news', 'feed.rss', 'feed.quote']);
    expect(Object.values(tools).some((t) => t.routineAction)).toBe(false);
    expect(tools['feed.recent'].readOnly).toBe(true);
    expect(tools['feed.publish'].readOnly).toBeUndefined();
  });

  it('publishes a checked post, once per routine firing', async () => {
    const ctx = fakeCtx();
    const call = { callId: 'c1', origin: { source: 'proactive' as const, routineRunId: 14 } };
    expect(await tools['feed.publish'].run({ post }, ctx, call)).toEqual({ ok: true, reply: 'Publicado no Feed: "PETR4 sobe 3%" (post 9).' });
    expect(ctx.db.runAsync.mock.calls[0]).toEqual(expect.arrayContaining([NOW, 'Mercado', 'PETR4 sobe 3%', 14]));
    expect(ctx.notifyChanged).toHaveBeenCalled();

    const again = fakeCtx({ id: 9 });
    expect((await tools['feed.publish'].run({ post }, again, call)).reply).toBe('Essa execução já publicou o post 9; nada novo.');
    expect(await tools['feed.publish'].run({ post: { ...post, title: '' } }, ctx)).toEqual({ ok: false, reply: expect.stringContaining('título') });
  });

  it('reads the news and says when a source is down', async () => {
    pages['https://news.google.com/rss/search'] = '<rss><item><title>Notícia</title><link>https://g.co/1</link><source>Jornal</source></item></rss>';
    expect((await tools['feed.news'].run({ query: 'Petrobras' }, fakeCtx())).reply).toBe('1. Notícia (Jornal · sem data)\n   https://g.co/1');
    expect(await tools['feed.rss'].run({ source: 'https://fora.do.ar/rss' }, fakeCtx())).toEqual({ ok: false, reply: expect.stringContaining('Não consegui') });
    expect(await tools['feed.rss'].run({ source: 'tag inválida!' }, fakeCtx())).toEqual({ ok: false, reply: expect.stringContaining('tag do Medium') });
  });

  it('reads quotes one by one, and says which it did not find', async () => {
    pages['https://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA'] = JSON.stringify({
      chart: { result: [{ meta: { regularMarketPrice: 38.2, currency: 'BRL' }, indicators: { quote: [{ close: [37, 38.2] }] } }] },
    });
    const r = await tools['feed.quote'].run({ symbols: 'PETR4, XPTO3' }, fakeCtx());
    expect(r.reply).toBe('PETR4: R$ 38,20, +3,2% no dia. Últimos fechamentos: 37,00; 38,20.\nXPTO3: não achei a cotação.');
  });

  it('lists the recent posts with the feedback', async () => {
    const ctx = fakeCtx();
    ctx.db.getAllAsync.mockResolvedValueOnce([
      { id: 1, created_at: NOW, topic: 'Seu dia', title: 'Chuva às 17h', summary: 's', thumb_json: null, featured: 0, facts_json: '[]', blocks_json: '[]', sources_json: '[]', routine_run_id: null, read_at: null, saved: 1, feedback: 1 },
    ]);
    expect((await tools['feed.recent'].run({}, ctx)).reply).toBe('06/12 09:00 · Seu dia · Chuva às 17h · útil · salvo');
  });
});
