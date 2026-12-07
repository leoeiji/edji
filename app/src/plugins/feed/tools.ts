import type { ObjectSchema, Tool, ValueSchema } from '@/core/plugin';
import { DIAGRAM_LIMITS } from './diagram';
import { BLOCK_LIMITS, LIMITS, parsePostDraft } from './post';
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

const L = BLOCK_LIMITS;
const D = DIAGRAM_LIMITS;
const num = (description: string): ValueSchema => ({ type: 'number', description });
const bool = (description: string): ValueSchema => ({ type: 'boolean', description });

/** One loose block: the kinds share fields, so the schema stays small; `readBlock` checks each kind and says what to fix. */
const BLOCK = obj(
  {
    kind: s('', { enum: ['text', 'heading', 'numbers', 'table', 'list', 'callout', 'quote', 'timeline', 'chart', 'image', 'diagram'] }),
    text: s(`text (até ${LIMITS.text}), heading (até ${L.heading}), callout (até ${L.callout}) e quote (até ${L.quote})`),
    title: s(`callout: até ${LIMITS.short}; diagram: até ${D.title}`),
    by: s('quote: quem disse'),
    url: s('image: https'),
    caption: s(`chart, image e diagram: até ${LIMITS.short}`),
    tone: TONE,
    numbered: bool('list: numerada'),
    values: { ...NUMBERS, description: 'chart: os números como são (preços, graus); o app põe na escala' } as ValueSchema,
    highlightFrom: n('chart: barras a partir deste índice ganham o tom'),
    items: arr(
      obj({ label: s(''), value: s(''), tone: TONE, title: s(''), detail: s(''), url: s(''), when: s(''), text: s('') }, []),
      LIMITS.items,
      `numbers: {label até ${L.factLabel}, value até ${L.factValue}, tone}, de 1 a ${L.numbersMax} (faixas de até ${L.numbersStrip}; valor curto, ex.: "67,2%"); ` +
        `list: {title, detail, url}; timeline: {when até ${L.when}, text até ${L.timelineText}}`,
    ),
    rows: arr(
      obj({ label: s(`até ${L.rowLabel}`), detail: s(`até ${L.rowDetail}: o que não cabe no value`), value: s(`até ${L.rowValue}, ex.: "R$ 38,20", "+3,2%"`), tone: TONE }, ['label', 'value']),
      LIMITS.items,
      'table: linhas de rótulo e valor',
    ),
    cite: arr({ type: 'integer' }, LIMITS.cite, 'text e callout: números das fontes de onde veio o texto (1 é a primeira de sources)'),
    layout: s(
      'diagram: flow (etapas, causa e efeito), cycle (volta ao início), tree (estrutura, por parent), compare (colunas), ' +
        'quadrant (itens em dois eixos), steps (sequência numerada), waterfall (como um número se forma) ou architecture (sistema, com zones e setas de volta)',
      { enum: ['flow', 'cycle', 'tree', 'compare', 'quadrant', 'steps', 'waterfall', 'architecture'] },
    ),
    nodes: arr(
      obj(
        {
          id: s('curto, ex.: "juros"'),
          label: s(`até ${D.label} caracteres; o resto vai em detail`),
          detail: s(`até ${D.detail}`),
          kind: s('step (padrão), start, store (banco de dados), external (fora do sistema), optional ou hero (o centro do assunto)', {
            enum: ['step', 'start', 'store', 'external', 'optional', 'hero'],
          }),
          focus: bool(`em destaque com a cor; no máximo ${D.focus} por diagrama`),
          parent: s('tree: id do node de cima'),
          column: n('compare: 0, 1 ou 2'),
          zone: s('architecture: id da zone'),
          tag: s(`architecture: tipo em até ${D.tag}, ex.: "API", "DB"`),
          x: num('quadrant: 0 a 1, da esquerda para a direita'),
          y: num('quadrant: 0 a 1, de baixo para cima'),
          value: num('waterfall: o primeiro é o valor de partida; os outros, quanto somam ou tiram'),
          total: bool('waterfall: a barra mostra a soma até aqui'),
        },
        ['id', 'label'],
      ),
      D.nodes,
      'diagram: as caixas, na ordem; o app desenha',
    ),
    edges: arr(
      obj({ from: s('id'), to: s('id'), label: s(`o que a seta diz, até ${D.edgeLabel}`), style: s('async (tracejada), net (pela rede) ou bad (falha)', { enum: ['async', 'net', 'bad'] }) }, [
        'from',
        'to',
      ]),
      D.edges,
      'diagram flow e architecture: as setas (sem edges, o flow liga cada node ao próximo); cycle: só para dar label',
    ),
    zones: arr(obj({ id: s(''), label: s(`até ${D.zoneLabel}, ex.: "Aparelho", "Nuvem"`) }, ['id', 'label']), D.zones, 'diagram architecture: regiões; com zones, todo node tem zone'),
    axes: obj({ x: arr(s(''), 2, '[baixo, alto]'), y: arr(s(''), 2, '[baixo, alto]') }, ['x', 'y'], `diagram quadrant: rótulos dos eixos, até ${D.axis} cada`),
    note: s(`diagram: uma frase de leitura, até ${D.note}, desenhada embaixo em itálico`),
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
    blocks: arr(BLOCK, LIMITS.blocks, `Corpo do post, na ordem: de 1 a ${LIMITS.blocks} blocos (curto: até 8; longo e explicativo: 15 a 40)`),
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
        'Publica um post no Feed, que a pessoa lê depois: curto para notícia simples, longo e explicativo como um post de blog para assunto difícil ' +
        '(carregue a skill feed.write_post antes). Na lista aparecem assunto, título, resumo e miniatura; ' +
        'aberto, os números do topo e os blocos. Escreva com o que as ferramentas trouxeram, sem inventar, e cite as fontes. ' +
        'Blocos: text (parágrafo), heading, numbers, table (linhas com rótulo e valor), list (itens com link), callout (alerta ou dica), ' +
        'quote, timeline (horário e texto), chart (números como são), image e diagram (só a estrutura: caixas, setas e zonas; o app posiciona e desenha). ' +
        'Respeite os tamanhos de cada campo: um texto longo demais é recusado com o motivo, e o post não sai. ' +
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
