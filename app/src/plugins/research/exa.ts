import type { Fetch, Hit, Page, ReadOptions, SearchOptions, SearchProvider } from './types';

/**
 * Exa (ADR 0031): `/search` with the passages for the query in the same call,
 * and `/contents` for the pages read in full. Bodies and parsers are pure;
 * [exaProvider] takes an injected fetch for tests.
 */

export const EXA_API = 'https://api.exa.ai';

/** Longest wait for one call; a page that takes longer is left out. */
export const EXA_TIMEOUT_MS = 20_000;

/** Characters of passages per result: enough to judge a page and to quote it. */
const HIGHLIGHT_CHARS = 1_200;

export function searchBody(query: string, opts: Pick<SearchOptions, 'max' | 'since' | 'news' | 'highlightsFor'>): Record<string, unknown> {
  return {
    query,
    type: 'auto',
    numResults: Math.max(1, Math.min(10, opts.max)),
    ...(opts.news ? { category: 'news' } : {}),
    ...(opts.since !== undefined ? { startPublishedDate: new Date(opts.since).toISOString() } : {}),
    contents: { highlights: { query: opts.highlightsFor ?? query, maxCharacters: HIGHLIGHT_CHARS } },
  };
}

export function contentsBody(urls: string[], maxChars: number): Record<string, unknown> {
  return { urls, text: { maxCharacters: maxChars } };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function when(v: unknown): number | undefined {
  const s = str(v);
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : undefined;
}

/** Only `https:` pages: their links reach the post and the chat, opened with nobody checking. */
const httpsUrl = (v: unknown): string | undefined => {
  const s = str(v);
  return s && /^https:\/\/[^\s/]+\.[^\s]+$/i.test(s) && s.length <= 2000 ? s : undefined;
};

/** Collapses the whitespace of scraped text, keeping paragraph breaks. */
export function tidy(s: string): string {
  return s
    .replace(/\r/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseJson(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

export function parseSearch(raw: string): Hit[] | null {
  const json = parseJson(raw);
  if (!json || !Array.isArray(json.results)) return null;
  const hits: Hit[] = [];
  for (const r of json.results) {
    if (!isObj(r)) continue;
    const url = httpsUrl(r.url);
    if (!url) continue;
    const highlights = Array.isArray(r.highlights) ? r.highlights.map(str).filter((h): h is string => !!h).map(tidy) : [];
    const publishedAt = when(r.publishedDate);
    const author = str(r.author);
    const image = httpsUrl(r.image);
    hits.push({
      url,
      title: str(r.title) ?? siteOf(url),
      ...(publishedAt !== undefined ? { publishedAt } : {}),
      ...(author ? { author } : {}),
      ...(image ? { image } : {}),
      highlights,
    });
  }
  return hits;
}

export function parseContents(raw: string, maxChars: number): Page[] | null {
  const json = parseJson(raw);
  if (!json || !Array.isArray(json.results)) return null;
  const pages: Page[] = [];
  for (const r of json.results) {
    if (!isObj(r)) continue;
    const url = httpsUrl(r.url);
    const text = str(r.text);
    if (!url || !text) continue;
    const publishedAt = when(r.publishedDate);
    const image = httpsUrl(r.image);
    pages.push({
      url,
      title: str(r.title) ?? siteOf(url),
      ...(publishedAt !== undefined ? { publishedAt } : {}),
      ...(image ? { image } : {}),
      text: tidy(text).slice(0, maxChars),
    });
  }
  return pages;
}

/** "https://www.bbc.com/news/x" → "bbc.com". */
export function siteOf(url: string): string {
  const m = url.match(/^https?:\/\/([^/?#]+)/i);
  return (m ? m[1] : url).replace(/^www\./i, '').toLowerCase();
}

/** Short Portuguese reason for a failed call; never the key. */
export function exaError(status: number): string {
  if (status === 401 || status === 403) return 'A chave da Exa foi recusada. Confira na tela Pesquisa.';
  if (status === 402) return 'A conta da Exa ficou sem crédito.';
  if (status === 429) return 'A Exa pediu para esperar (limite de pedidos). Tente de novo em instantes.';
  return 'Não consegui falar com a Exa agora.';
}

async function post(fetch: Fetch, key: string, path: string, body: unknown, signal?: AbortSignal): Promise<{ ok: true; raw: string } | { ok: false; error: string }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), EXA_TIMEOUT_MS);
  const onAbort = () => abort.abort();
  signal?.addEventListener?.('abort', onAbort);
  try {
    const r = await fetch(`${EXA_API}${path}`, {
      method: 'POST',
      signal: abort.signal,
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(body),
    });
    if (!r.ok) return { ok: false, error: exaError(r.status) };
    return { ok: true, raw: await r.text() };
  } catch {
    return { ok: false, error: 'Não consegui falar com a Exa agora (sem rede ou demorou demais).' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

export function exaProvider(fetch: Fetch, key: string): SearchProvider {
  return {
    id: 'exa',
    async search(query, opts) {
      const r = await post(fetch, key, '/search', searchBody(query, opts), opts.signal);
      if (!r.ok) return { error: r.error };
      const hits = parseSearch(r.raw);
      return hits ? { hits } : { error: 'A Exa respondeu algo que não entendi.' };
    },
    async read(urls, opts: ReadOptions) {
      if (urls.length === 0) return { pages: [] };
      const r = await post(fetch, key, '/contents', contentsBody(urls, opts.maxChars), opts.signal);
      if (!r.ok) return { error: r.error };
      const pages = parseContents(r.raw, opts.maxChars);
      return pages ? { pages } : { error: 'A Exa respondeu algo que não entendi.' };
    },
  };
}

