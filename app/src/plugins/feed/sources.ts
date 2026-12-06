/**
 * Public sources the feed's agents read (ADR 0030): weather (Open-Meteo),
 * news (Google News RSS), any RSS or Atom feed (Medium tags and authors) and
 * quotes (Yahoo Finance). No key and no account: only the query leaves the
 * device. Parsers are pure; [fetchText] takes an injected fetch for tests.
 */

export type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** Longest wait for a source; a slow one should not hold the whole post. */
export const SOURCE_TIMEOUT_MS = 10_000;

export async function fetchText(fetch: Fetch, url: string): Promise<string | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SOURCE_TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: abort.signal, headers: { Accept: '*/*', 'User-Agent': 'Mozilla/5.0 (Linux; Android) Edji' } });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- formatting (no Intl in Hermes for pt-BR)

/** 1234.5 → "1.234,50". */
export function brNumber(n: number, decimals = 2): string {
  const [int, dec] = Math.abs(n).toFixed(decimals).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '−' : ''}${grouped}${dec ? `,${dec}` : ''}`;
}

/** 3.21 → "+3,2%". */
export function brPercent(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${brNumber(Math.abs(n), 1)}%`;
}

// ---------- RSS and Atom

export type FeedItem = { title: string; url: string; source?: string; publishedAt?: number; image?: string; snippet?: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function unwrap(s: string): string {
  const cdata = s.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return cdata ? cdata[1] : decodeEntities(s);
}

function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? unwrap(m[1]).trim() : null;
}

function attr(xml: string, name: string, attribute: string): string | null {
  const m = xml.match(new RegExp(`<${name}\\s[^>]*${attribute}="([^"]+)"`, 'i'));
  return m ? decodeEntities(m[1]) : null;
}

export function stripHtml(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function imageOf(xml: string, html: string): string | undefined {
  const fromMedia = attr(xml, 'media:content', 'url') ?? attr(xml, 'media:thumbnail', 'url');
  if (fromMedia) return fromMedia;
  const enclosure = xml.match(/<enclosure\s[^>]*url="([^"]+)"[^>]*type="image/i);
  if (enclosure) return decodeEntities(enclosure[1]);
  const img = html.match(/<img\s[^>]*src="([^"]+)"/i);
  return img ? decodeEntities(img[1]) : undefined;
}

/** Whether a description only repeats the title (or the other way around). */
function repeats(snippet: string, title: string): boolean {
  return snippet.startsWith(title.slice(0, 30)) || title.startsWith(snippet.slice(0, 30));
}

/**
 * Items of an RSS 2.0 or Atom document, in the order given: title, link,
 * source (Google News puts it in `<source>`), date, a picture when the feed
 * has one, and the start of the text.
 */
export function parseFeed(xml: string, max = 10): FeedItem[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const items: FeedItem[] = [];
  for (const b of blocks) {
    const title = tag(b, 'title');
    const link = tag(b, 'link') || attr(b, 'link', 'href');
    if (!title || !link || !/^https?:\/\//.test(link)) continue;
    const html = tag(b, 'content:encoded') ?? tag(b, 'description') ?? tag(b, 'summary') ?? tag(b, 'content') ?? '';
    const date = tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated');
    const when = date ? Date.parse(date) : NaN;
    const source = tag(b, 'source') ?? undefined;
    const image = imageOf(b, html);
    const snippet = stripHtml(html).slice(0, 200) || undefined;
    items.push({
      title: stripHtml(title),
      url: link,
      ...(source ? { source: stripHtml(source) } : {}),
      ...(Number.isFinite(when) ? { publishedAt: when } : {}),
      ...(image && image.startsWith('https://') ? { image } : {}),
      // Google News repeats the title as the description: not worth the tokens.
      ...(snippet && !repeats(snippet, stripHtml(title)) ? { snippet } : {}),
    });
    if (items.length >= max) break;
  }
  return items;
}

/** "há 3 h", "ontem", "12/11": how old an item is, for the model to pick fresh ones. */
export function age(at: number | undefined, now: number): string {
  if (at === undefined) return 'sem data';
  const h = Math.floor((now - at) / 3_600_000);
  if (h < 1) return 'agora há pouco';
  if (h < 24) return `há ${h} h`;
  if (h < 48) return 'ontem';
  const d = new Date(at);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** What the model reads from a list of items: one line each, with the link and the picture when there is one. */
export function itemsText(items: FeedItem[], now: number): string {
  if (items.length === 0) return 'Nada encontrado.';
  return items
    .map((it, i) => {
      const meta = [it.source, age(it.publishedAt, now)].filter(Boolean).join(' · ');
      const lines = [`${i + 1}. ${it.title} (${meta})`, `   ${it.url}`];
      if (it.image) lines.push(`   imagem: ${it.image}`);
      if (it.snippet) lines.push(`   ${it.snippet}`);
      return lines.join('\n');
    })
    .join('\n');
}

export function googleNewsUrl(query: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
}

/** "agentes" → Medium's tag feed; a URL is used as it is. */
export function feedUrl(source: string): string | null {
  const s = source.trim();
  if (/^https:\/\/\S+$/.test(s)) return s;
  const tagName = s.replace(/^medium:/i, '').trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9-]{2,40}$/.test(tagName) ? `https://medium.com/feed/tag/${tagName}` : null;
}

// ---------- Weather (Open-Meteo)

const WEATHER: [number, string][] = [
  [0, 'céu limpo'],
  [3, 'parcialmente nublado'],
  [48, 'neblina'],
  [57, 'garoa'],
  [67, 'chuva'],
  [77, 'neve'],
  [82, 'pancadas de chuva'],
  [86, 'neve'],
  [99, 'tempestade'],
];

export function weatherWord(code: number): string {
  if (code === 1 || code === 2) return 'poucas nuvens';
  return WEATHER.find(([max]) => code <= max)?.[1] ?? 'tempo instável';
}

export function geocodeUrl(place: string): string {
  return `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=pt&format=json`;
}

export function forecastUrl(lat: number, lon: number): string {
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,weather_code&hourly=temperature_2m,precipitation_probability' +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2'
  );
}

export type Place = { name: string; lat: number; lon: number };

export function parsePlace(json: string): Place | null {
  try {
    const r = JSON.parse(json)?.results?.[0];
    if (!r || typeof r.latitude !== 'number' || typeof r.longitude !== 'number') return null;
    return { name: [r.name, r.admin1].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude };
  } catch {
    return null;
  }
}

/**
 * Today's weather in a few lines: now, high and low, the hours with rain and
 * the temperature every two hours (for a chart), from `hourly` local times.
 */
export function weatherText(json: string, place: string): string | null {
  try {
    const w = JSON.parse(json);
    const now = Math.round(w.current.temperature_2m);
    const word = weatherWord(w.current.weather_code);
    const max = Math.round(w.daily.temperature_2m_max[0]);
    const min = Math.round(w.daily.temperature_2m_min[0]);
    const day: string = w.daily.time?.[0] ?? String(w.hourly.time[0]).slice(0, 10);
    const hours: { h: number; t: number; p: number }[] = [];
    (w.hourly.time as string[]).forEach((iso, i) => {
      if (!iso.startsWith(day)) return;
      hours.push({ h: Number(iso.slice(11, 13)), t: Math.round(w.hourly.temperature_2m[i]), p: Math.round(w.hourly.precipitation_probability?.[i] ?? 0) });
    });
    const rainy = hours.filter((x) => x.p >= 50 && x.h >= 6);
    const rain = rainy.length ? `Chuva provável: ${rainy.map((x) => `${x.h}h ${x.p}%`).join(', ')}.` : 'Sem chuva provável hoje.';
    const curve = hours.filter((x) => x.h >= 6 && x.h <= 22 && x.h % 2 === 0).map((x) => `${x.h}h ${x.t}°`).join(', ');
    return `${place}: agora ${now}°, ${word}. Máxima ${max}°, mínima ${min}°. ${rain}\nTemperatura: ${curve}.`;
  } catch {
    return null;
  }
}

// ---------- Quotes (Yahoo Finance chart API)

/** "PETR4" → "PETR4.SA" (B3); "dólar"/"USD" → "BRL=X"; anything else as typed. */
export function yahooSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  if (/^(USD|DOLAR|DÓLAR)$/.test(s)) return 'BRL=X';
  if (/^(EUR|EURO)$/.test(s)) return 'EURBRL=X';
  if (/^(IBOV|IBOVESPA)$/.test(s)) return '^BVSP';
  if (/^[A-Z]{4}\d{1,2}$/.test(s)) return `${s}.SA`;
  return s;
}

export function quoteUrl(symbol: string): string {
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?range=1mo&interval=1d`;
}

export type Quote = { symbol: string; price: number; changePct: number; currency: string; closes: number[] };

export function parseQuote(json: string, symbol: string): Quote | null {
  try {
    const r = JSON.parse(json)?.chart?.result?.[0];
    const price = r?.meta?.regularMarketPrice;
    const prev = r?.meta?.chartPreviousClose ?? r?.meta?.previousClose;
    const closes = ((r?.indicators?.quote?.[0]?.close ?? []) as (number | null)[]).filter((n): n is number => typeof n === 'number');
    if (typeof price !== 'number') return null;
    // The day's change is against the last close before today's, when the series has it.
    const base = closes.length >= 2 ? closes[closes.length - 2] : prev;
    const changePct = typeof base === 'number' && base > 0 ? ((price - base) / base) * 100 : 0;
    return { symbol: symbol.trim().toUpperCase(), price, changePct, currency: r.meta.currency ?? '', closes: closes.slice(-20) };
  } catch {
    return null;
  }
}

export function quoteText(q: Quote): string {
  const money = q.currency === 'BRL' ? `R$ ${brNumber(q.price)}` : `${brNumber(q.price)} ${q.currency}`.trim();
  return `${q.symbol}: ${money}, ${brPercent(q.changePct)} no dia. Últimos fechamentos: ${q.closes.map((n) => brNumber(n)).join('; ')}.`;
}
