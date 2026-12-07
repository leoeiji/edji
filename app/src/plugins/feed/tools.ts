import type { ObjectSchema, Tool, ValueSchema } from '@/core/plugin';
import { DIAGRAM_LIMITS } from './diagram';
import { LIMITS, parsePostDraft } from './post';
import {
  type Fetch,
  feedUrl,
  fetchText,
  forecastUrl,
  geocodeUrl,
  googleNewsUrl,
  itemsText,
  parseFeed,
  parsePlace,
  parseQuote,
  quoteText,
  quoteUrl,
  weatherText,
} from './sources';
import { insertPost, listPosts } from './store';

const s = (description: string, extra: Partial<{ enum: string[] }> = {}): ValueSchema => ({ type: 'string', ...(description ? { description } : {}), ...extra });
const n = (description: string): ValueSchema => ({ type: 'integer', description });
const obj = (properties: Record<string, ValueSchema>, required: string[], description?: string): ObjectSchema => ({
  type: 'object',
  properties,
  required,
  ...(description ? { description } : {}),
});
const arr = (items: ValueSchema, max: number, description?: string): ValueSchema => ({ type: 'array', items, maxItems: max, ...(description ? { description } : {}) });

const TONE = s('neutral, good (boa notícia), bad (má notícia) ou accent', { enum: ['neutral', 'good', 'bad', 'accent'] });
const FACT = obj({ label: s('Rótulo curto, ex.: "Máx"'), value: s('Valor curto, ex.: "27°"'), tone: TONE }, ['label', 'value']);
const NUMBERS: ValueSchema = { type: 'array', items: { type: 'number' }, minItems: LIMITS.chartMin, maxItems: LIMITS.chartMax };

/** One loose block: the kinds share fields, so the schema stays small; `parseBlock` checks each kind. */
const BLOCK = obj(
  {
    kind: s('', { enum: ['text', 'heading', 'numbers', 'table', 'list', 'callout', 'quote', 'timeline', 'chart', 'image', 'diagram'] }),
    text: s('text, heading, callout e quote'),
    title: s('callout'),
    by: s('quote: quem disse'),
    url: s('image: https'),
    caption: s('chart e image'),
    tone: TONE,
    numbered: { type: 'boolean', description: 'list: numerada' },
    values: { ...NUMBERS, description: 'chart: os números como são (preços, graus); o app põe na escala' } as ValueSchema,
    highlightFrom: n('chart: barras a partir deste índice ganham o tom'),
    items: arr(
      obj({ label: s(''), value: s(''), tone: TONE, title: s(''), detail: s(''), url: s(''), when: s(''), text: s('') }, []),
      LIMITS.items,
      'numbers: {label, value, tone}; list: {title, detail, url}; timeline: {when, text}',
    ),
    rows: arr(obj({ label: s(''), detail: s(''), value: s(''), tone: TONE }, ['label', 'value']), LIMITS.items, 'table'),
    cite: arr({ type: 'integer' }, LIMITS.cite, 'text e callout: números das fontes de onde veio o texto (1 é a primeira de sources)'),
    layout: s('diagram: flow (etapas, causa e efeito), cycle (volta ao início), tree (estrutura, por parent) ou compare (colunas)', {
      enum: ['flow', 'cycle', 'tree', 'compare'],
    }),
    nodes: arr(
      obj(
        { id: s('curto, ex.: "juros"'), label: s(`até ${DIAGRAM_LIMITS.label} caracteres`), detail: s(''), tone: TONE, parent: s('tree: id do node de cima'), column: n('compare: 0, 1 ou 2') },
        ['id', 'label'],
      ),
      DIAGRAM_LIMITS.nodes,
      'diagram: as caixas, na ordem',
    ),
    edges: arr(obj({ from: s('id'), to: s('id'), label: s('o que a seta diz, curto') }, ['from', 'to']), DIAGRAM_LIMITS.edges, 'diagram flow: as setas; sem edges, uma seta de cada node para o próximo'),
  },
  ['kind'],
);

const POST_SCHEMA = obj(
  {
    topic: s(`Assunto em uma ou duas palavras (até ${LIMITS.topic}), ex.: "Mercado", "Seu dia", "Agentes"`),
    title: s('Título que diz a novidade, não o assunto: "PETR4 sobe 3% com o dividendo", não "Cotação de hoje"'),
    summary: s('Uma ou duas frases: o que a pessoa precisa saber mesmo sem abrir'),
    thumb: obj(
      {
        kind: s('image: a foto da notícia ou do artigo; number: um número grande; chart: barras com o número embaixo', { enum: ['image', 'number', 'chart'] }),
        url: s('image: https, a imagem que a fonte trouxe'),
        value: s('number e chart: até 8 caracteres, ex.: "+3,2%", "27°"'),
        label: s('number: rótulo pequeno'),
        values: NUMBERS,
        tone: TONE,
        highlightFrom: n('chart: barras a partir deste índice ganham o tom'),
      },
      ['kind'],
      'Miniatura da lista. Prefira a imagem da fonte; sem imagem, um número ou mini gráfico.',
    ),
    featured: { type: 'boolean', description: 'Destaque do dia (imagem larga no topo). Só com thumb image e no máximo um por dia.' },
    facts: arr(FACT, LIMITS.facts, 'Até 3 números no topo do post aberto'),
    blocks: arr(BLOCK, LIMITS.blocks, 'Corpo do post, na ordem: de 1 a 12 blocos'),
    sources: arr(obj({ title: s(''), url: s('https') }, ['title', 'url']), LIMITS.sources, 'Links de onde veio cada fato'),
  },
  ['topic', 'title', 'summary', 'blocks'],
);

const MAX_ITEMS = 8;

const clampMax = (v: unknown, dflt: number) => (Number.isInteger(v) ? Math.max(1, Math.min(MAX_ITEMS, v as number)) : dflt);

function dayHour(at: number): string {
  const d = new Date(at);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const UNREACHABLE = 'Não consegui ler essa fonte agora (sem rede ou fora do ar).';

/**
 * The feed's tools (ADR 0030). `feed.publish` writes a post: in the chat when
 * the person asks, or in a routine firing with reply `feed`, which ties the
 * post to the firing (one per firing). The sources (`web`) read public pages
 * with only the query; `feed.recent` reads what was already published, so a
 * monitor doesn't repeat itself.
 */
export function feedTools(fetch: Fetch = globalThis.fetch as unknown as Fetch, now: () => number = Date.now): Tool<any>[] {
  return [
    {
      name: 'feed.publish',
      label: 'Publicar post',
      doing: 'Publicando no Feed',
      description:
        'Publica um post no Feed, que a pessoa lê depois, como um artigo curto. Na lista aparecem assunto, título, resumo e miniatura; ' +
        'aberto, os números do topo e os blocos. Escreva com o que as ferramentas trouxeram, sem inventar, e cite as fontes. ' +
        'Blocos: text (parágrafo), heading, numbers, table (linhas com rótulo e valor), list (itens com link), callout (alerta ou dica), ' +
        'quote, timeline (horário e texto), chart (números como são), image e diagram (caixas e setas: um processo, causa e efeito, uma estrutura ou uma comparação). ' +
        'Com fontes, cada text com fatos leva cite com os números das fontes (1 é a primeira de sources).',
      parameters: obj({ post: POST_SCHEMA }, ['post']),
      run: async (params: { post?: unknown }, ctx, call) => {
        const parsed = parsePostDraft(params.post);
        if (!parsed.ok) return { ok: false, reply: parsed.reason };
        const runId = call?.origin.routineRunId ?? null;
        const { id, created } = await insertPost(ctx.db, parsed.value, now(), runId);
        ctx.notifyChanged();
        if (!created) return { ok: true, reply: `Essa execução já publicou o post ${id}; nada novo.` };
        return { ok: true, reply: `Publicado no Feed: "${parsed.value.title}" (post ${id}).` };
      },
    },
    {
      name: 'feed.recent',
      label: 'Ver posts',
      doing: 'Lendo o Feed',
      readOnly: true,
      description: 'Os posts mais recentes do Feed (data, assunto, título e se a pessoa achou útil), para não repetir o que já saiu.',
      parameters: obj({ max: n(`Quantos, até 20 (padrão 10)`) }, []),
      run: async (params: { max?: number }, ctx) => {
        const max = Number.isInteger(params.max) ? Math.max(1, Math.min(20, params.max!)) : 10;
        const posts = await listPosts(ctx.db, 'all', max);
        if (posts.length === 0) return { ok: true, reply: 'O Feed está vazio.' };
        const mark = (f: -1 | 0 | 1) => (f === 1 ? ' · útil' : f === -1 ? ' · não útil' : '');
        return {
          ok: true,
          reply: posts.map((p) => `${dayHour(p.createdAt)} · ${p.topic} · ${p.title}${mark(p.feedback)}${p.saved ? ' · salvo' : ''}`).join('\n'),
        };
      },
    },
    {
      name: 'feed.weather',
      label: 'Ver o clima',
      doing: 'Vendo o clima',
      web: true,
      description: 'Clima de hoje numa cidade (Open-Meteo): agora, máxima, mínima, horas com chuva e a temperatura ao longo do dia.',
      parameters: obj({ place: s('Cidade, ex.: "São Paulo"') }, ['place']),
      run: async (params: { place?: string }) => {
        const place = String(params.place ?? '').trim();
        if (!place) return { ok: false, reply: 'Falta a cidade.' };
        const geo = await fetchText(fetch, geocodeUrl(place));
        if (geo === null) return { ok: false, reply: UNREACHABLE };
        const found = parsePlace(geo);
        if (!found) return { ok: false, reply: `Não achei a cidade "${place}".` };
        const forecast = await fetchText(fetch, forecastUrl(found.lat, found.lon));
        const text = forecast === null ? null : weatherText(forecast, found.name);
        return text ? { ok: true, reply: text } : { ok: false, reply: UNREACHABLE };
      },
    },
    {
      name: 'feed.news',
      label: 'Buscar notícias',
      doing: 'Buscando notícias',
      web: true,
      description: 'Notícias recentes sobre um assunto (Google Notícias, em português): título, veículo, quando e link.',
      parameters: obj({ query: s('O que buscar, ex.: "Petrobras", "inteligência artificial when:1d"'), max: n(`Quantas, até ${MAX_ITEMS} (padrão 5)`) }, ['query']),
      run: async (params: { query?: string; max?: number }) => {
        const query = String(params.query ?? '').trim();
        if (!query) return { ok: false, reply: 'Falta o que buscar.' };
        const xml = await fetchText(fetch, googleNewsUrl(query));
        if (xml === null) return { ok: false, reply: UNREACHABLE };
        return { ok: true, reply: itemsText(parseFeed(xml, clampMax(params.max, 5)), now()) };
      },
    },
    {
      name: 'feed.rss',
      label: 'Ler feed',
      doing: 'Lendo artigos',
      web: true,
      description:
        'Itens novos de um feed RSS ou Atom: um link https de feed, ou uma tag do Medium (ex.: "ai-agents"). ' +
        'Traz título, data, link, a imagem quando houver e o começo do texto.',
      parameters: obj({ source: s('Link https do feed, ou a tag do Medium'), max: n(`Quantos, até ${MAX_ITEMS} (padrão 5)`) }, ['source']),
      run: async (params: { source?: string; max?: number }) => {
        const url = feedUrl(String(params.source ?? ''));
        if (!url) return { ok: false, reply: 'Passe um link https de feed ou uma tag do Medium, ex.: "ai-agents".' };
        const xml = await fetchText(fetch, url);
        if (xml === null) return { ok: false, reply: UNREACHABLE };
        return { ok: true, reply: itemsText(parseFeed(xml, clampMax(params.max, 5)), now()) };
      },
    },
    {
      name: 'feed.quote',
      label: 'Ver cotação',
      doing: 'Vendo cotações',
      web: true,
      description:
        'Cotação de ativos (Yahoo Finance, com atraso): preço, variação do dia e os fechamentos do último mês. ' +
        'Ações da B3 pelo código (PETR4), ETFs (IVVB11), "dólar", "euro", "ibovespa" ou o símbolo do Yahoo.',
      parameters: obj({ symbols: s('Até 5, separados por vírgula, ex.: "PETR4, IVVB11, dólar"') }, ['symbols']),
      run: async (params: { symbols?: string }) => {
        const symbols = String(params.symbols ?? '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 5);
        if (symbols.length === 0) return { ok: false, reply: 'Falta o código do ativo.' };
        const lines = await Promise.all(
          symbols.map(async (sym) => {
            const json = await fetchText(fetch, quoteUrl(sym));
            const q = json === null ? null : parseQuote(json, sym);
            return q ? quoteText(q) : `${sym.toUpperCase()}: não achei a cotação.`;
          }),
        );
        return { ok: true, reply: lines.join('\n') };
      },
    },
  ];
}
