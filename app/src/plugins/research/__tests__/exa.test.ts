import { contentsBody, exaProvider, parseContents, parseSearch, searchBody, siteOf, tidy } from '../exa';
import type { Fetch } from '../types';

const SEARCH = JSON.stringify({
  requestId: 'r1',
  results: [
    {
      id: 'a',
      url: 'https://www.bcb.gov.br/detalhenoticia/123',
      title: 'Copom eleva a Selic para 15,25%',
      publishedDate: '2026-12-10T21:30:00.000Z',
      author: null,
      image: 'https://www.bcb.gov.br/img.jpg',
      highlights: ['O Comitê decidiu elevar a taxa   Selic em 0,5 ponto.', ''],
    },
    { id: 'b', url: 'http://inseguro.com/x', title: 'Sem https', highlights: [] },
    { id: 'c', url: 'https://exemplo.com/sem-titulo', image: 'http://img.com/a.png' },
  ],
  costDollars: { total: 0.008 },
});

describe('exa', () => {
  it('asks /search for the passages of the question, with the date and category filters', () => {
    expect(searchBody('selic', { max: 6, since: Date.UTC(2026, 11, 1), news: true, highlightsFor: 'Por que a Selic subiu?' })).toEqual({
      query: 'selic',
      type: 'auto',
      numResults: 6,
      category: 'news',
      startPublishedDate: '2026-12-01T00:00:00.000Z',
      contents: { highlights: { query: 'Por que a Selic subiu?', maxCharacters: 1200 } },
    });
    expect(searchBody('x', { max: 40 })).toEqual({ query: 'x', type: 'auto', numResults: 10, contents: { highlights: { query: 'x', maxCharacters: 1200 } } });
    expect(contentsBody(['https://a.com'], 6000)).toEqual({ urls: ['https://a.com'], text: { maxCharacters: 6000 } });
  });

  it('keeps only https results, with date, picture and tidy passages', () => {
    expect(parseSearch(SEARCH)).toEqual([
      {
        url: 'https://www.bcb.gov.br/detalhenoticia/123',
        title: 'Copom eleva a Selic para 15,25%',
        publishedAt: Date.UTC(2026, 11, 10, 21, 30),
        image: 'https://www.bcb.gov.br/img.jpg',
        highlights: ['O Comitê decidiu elevar a taxa Selic em 0,5 ponto.'],
      },
      { url: 'https://exemplo.com/sem-titulo', title: 'exemplo.com', highlights: [] },
    ]);
    expect(parseSearch('not json')).toBeNull();
    expect(parseSearch('{"error":"x"}')).toBeNull();
  });

  it('reads pages cut to the limit and drops the empty ones', () => {
    const raw = JSON.stringify({
      results: [
        { url: 'https://a.com/1', title: 'A', text: 'Linha um.\n\n\n\nLinha   dois.' },
        { url: 'https://b.com/2', title: 'B', text: '' },
      ],
      statuses: [{ id: 'https://b.com/2', status: 'error', error: { tag: 'CRAWL_NOT_FOUND', httpStatusCode: 404 } }],
    });
    expect(parseContents(raw, 12)).toEqual([{ url: 'https://a.com/1', title: 'A', text: 'Linha um.\n\nL' }]);
    expect(tidy(' a \t b \n\n\n\n c ')).toBe('a b\n\nc');
    expect(siteOf('https://www.Folha.uol.com.br/x?y')).toBe('folha.uol.com.br');
  });

  it('posts with the key in a header and turns HTTP errors into short reasons, never the key', async () => {
    const calls: { url: string; init: Parameters<Fetch>[1] }[] = [];
    let status = 200;
    const fetch: Fetch = async (url, init) => {
      calls.push({ url, init });
      return { ok: status === 200, status, text: async () => SEARCH };
    };
    const exa = exaProvider(fetch, 'segredo');
    const r = await exa.search('selic', { max: 3 });
    expect('hits' in r && r.hits).toHaveLength(2);
    expect(calls[0].url).toBe('https://api.exa.ai/search');
    expect(calls[0].init).toMatchObject({ method: 'POST', headers: { 'x-api-key': 'segredo', 'Content-Type': 'application/json' } });
    expect(calls[0].init?.body).not.toContain('segredo');

    status = 401;
    expect(await exa.search('selic', { max: 3 })).toEqual({ error: 'A chave da Exa foi recusada. Confira na tela Pesquisa.' });
    status = 429;
    expect(await exa.read(['https://a.com'], { maxChars: 100 })).toEqual({ error: expect.stringContaining('limite') });
    expect(await exa.read([], { maxChars: 100 })).toEqual({ pages: [] });

    const offline = exaProvider(async () => {
      throw new Error('network');
    }, 'k');
    expect(await offline.search('x', { max: 1 })).toEqual({ error: expect.stringContaining('sem rede') });
  });
});
