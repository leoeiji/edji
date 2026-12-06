import {
  age,
  brNumber,
  brPercent,
  feedUrl,
  fetchText,
  googleNewsUrl,
  itemsText,
  parseFeed,
  parsePlace,
  parseQuote,
  quoteText,
  weatherText,
  yahooSymbol,
  type Fetch,
} from '../sources';

const NOW = new Date(2026, 11, 6, 9, 0).getTime();

const RSS = `<?xml version="1.0"?><rss><channel><title>Notícias</title>
<item><title>Petrobras anuncia dividendos - Jornal X</title><link>https://news.google.com/a</link>
<pubDate>${new Date(NOW - 3 * 3_600_000).toUTCString()}</pubDate><source url="https://jornalx.com">Jornal X</source>
<description>&lt;a href="https://news.google.com/a"&gt;Petrobras anuncia dividendos&lt;/a&gt;</description></item>
<item><title><![CDATA[Agentes & ferramentas]]></title><link>https://medium.com/p/1</link>
<content:encoded><![CDATA[<p><img src="https://cdn-images.medium.com/1.png"/>Como montar um agente que usa ferramentas.</p>]]></content:encoded></item>
<item><title>Sem link</title></item>
</channel></rss>`;

const ATOM = `<feed><entry><title>Post do blog</title><link href="https://blog.exemplo.com/1"/><updated>2026-12-05T10:00:00Z</updated>
<summary>Resumo do post.</summary><media:thumbnail url="https://blog.exemplo.com/1.jpg"/></entry></feed>`;

describe('feeds', () => {
  it('reads RSS items with source, date, picture and text', () => {
    const items = parseFeed(RSS);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual(expect.objectContaining({ title: 'Petrobras anuncia dividendos - Jornal X', url: 'https://news.google.com/a', source: 'Jornal X' }));
    // Google News repeats the title as the description: dropped.
    expect(items[0].snippet).toBeUndefined();
    expect(items[1]).toEqual(expect.objectContaining({ title: 'Agentes & ferramentas', image: 'https://cdn-images.medium.com/1.png', snippet: 'Como montar um agente que usa ferramentas.' }));
  });

  it('reads Atom entries', () => {
    expect(parseFeed(ATOM)).toEqual([
      { title: 'Post do blog', url: 'https://blog.exemplo.com/1', publishedAt: Date.parse('2026-12-05T10:00:00Z'), image: 'https://blog.exemplo.com/1.jpg', snippet: 'Resumo do post.' },
    ]);
  });

  it('writes the items for the model, one per line, with how old they are', () => {
    const text = itemsText(parseFeed(RSS), NOW);
    expect(text).toContain('1. Petrobras anuncia dividendos - Jornal X (Jornal X · há 3 h)\n   https://news.google.com/a');
    expect(text).toContain('imagem: https://cdn-images.medium.com/1.png');
    expect(itemsText([], NOW)).toBe('Nada encontrado.');
    expect(age(NOW - 30 * 3_600_000, NOW)).toBe('ontem');
  });

  it('builds the addresses of news searches and Medium tags', () => {
    expect(googleNewsUrl('inteligência artificial')).toBe('https://news.google.com/rss/search?q=intelig%C3%AAncia%20artificial&hl=pt-BR&gl=BR&ceid=BR:pt-419');
    expect(feedUrl('AI Agents')).toBe('https://medium.com/feed/tag/ai-agents');
    expect(feedUrl('https://exemplo.com/rss')).toBe('https://exemplo.com/rss');
    expect(feedUrl('http://exemplo.com/rss')).toBeNull();
  });
});

describe('weather', () => {
  it('finds a city and sums up the day', () => {
    expect(parsePlace(JSON.stringify({ results: [{ name: 'São Paulo', admin1: 'São Paulo', latitude: -23.5, longitude: -46.6 }] }))).toEqual({ name: 'São Paulo, São Paulo', lat: -23.5, lon: -46.6 });
    expect(parsePlace('{}')).toBeNull();
    const hours = Array.from({ length: 24 }, (_, h) => `2026-12-06T${String(h).padStart(2, '0')}:00`);
    const json = JSON.stringify({
      current: { temperature_2m: 22.4, weather_code: 2 },
      daily: { time: ['2026-12-06'], temperature_2m_max: [27.2], temperature_2m_min: [18.6] },
      hourly: { time: hours, temperature_2m: hours.map((_, h) => 18 + h / 3), precipitation_probability: hours.map((_, h) => (h === 17 ? 70 : 10)) },
    });
    const text = weatherText(json, 'São Paulo');
    expect(text).toMatch(/^São Paulo: agora 22°, poucas nuvens\. Máxima 27°, mínima 19°\. Chuva provável: 17h 70%\./);
    expect(text).toContain('Temperatura: 6h 20°, 8h 21°');
  });
});

describe('quotes', () => {
  it('maps B3 tickers, currencies and the index to Yahoo symbols', () => {
    expect(yahooSymbol('petr4')).toBe('PETR4.SA');
    expect(yahooSymbol('IVVB11')).toBe('IVVB11.SA');
    expect(yahooSymbol('dólar')).toBe('BRL=X');
    expect(yahooSymbol('ibovespa')).toBe('^BVSP');
    expect(yahooSymbol('AAPL')).toBe('AAPL');
  });

  it('reads the price, the day change and the last closes', () => {
    const json = JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 38.2, currency: 'BRL', chartPreviousClose: 30 }, indicators: { quote: [{ close: [36, null, 37, 38.2] }] } }] } });
    const q = parseQuote(json, 'petr4')!;
    expect(q.changePct).toBeCloseTo(3.24, 2);
    expect(quoteText(q)).toBe('PETR4: R$ 38,20, +3,2% no dia. Últimos fechamentos: 36,00; 37,00; 38,20.');
    expect(parseQuote('{"chart":{"result":null}}', 'x')).toBeNull();
  });

  it('formats numbers the Brazilian way', () => {
    expect(brNumber(1234.5)).toBe('1.234,50');
    expect(brPercent(-0.04)).toBe('−0,0%');
    expect(brPercent(-1.26)).toBe('−1,3%');
  });
});

describe('fetchText', () => {
  it('returns null instead of throwing when the source fails', async () => {
    const down: Fetch = async () => {
      throw new Error('offline');
    };
    const error: Fetch = async () => ({ ok: false, status: 500, text: async () => '' });
    expect(await fetchText(down, 'https://x.com')).toBeNull();
    expect(await fetchText(error, 'https://x.com')).toBeNull();
  });
});
