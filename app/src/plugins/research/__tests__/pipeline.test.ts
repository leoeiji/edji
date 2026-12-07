import { canonical, deepSearch, dossierText, DOSSIER_CHARS, GAPS_INSTRUCTIONS, jsonObject, NOTES_INSTRUCTIONS, parseNotes, pickHits, PLAN_INSTRUCTIONS, type Light } from '../pipeline';
import type { Hit, Page, SearchOptions, SearchProvider } from '../types';

const NOW = new Date(2026, 11, 7, 9, 0).getTime();
const hit = (url: string, highlights: string[] = [`Trecho de ${url}`]): Hit => ({ url, title: `Título ${url}`, highlights });

/** A provider with fixed results per query; records what was asked. */
function fakeProvider(results: Record<string, Hit[]>, { failRead = false } = {}) {
  const searches: { query: string; opts: SearchOptions }[] = [];
  const reads: string[][] = [];
  const provider: SearchProvider = {
    id: 'fake',
    async search(query, opts) {
      searches.push({ query, opts });
      return results[query] ? { hits: results[query] } : { error: 'Não consegui falar com a Exa agora.' };
    },
    async read(urls) {
      reads.push(urls);
      if (failRead) return { error: 'A conta da Exa ficou sem crédito.' };
      return { pages: urls.map((url): Page => ({ url, title: `Título ${url}`, text: `Texto completo de ${url}` })) };
    },
  };
  return { provider, searches, reads };
}

/** A light model that answers by instruction. */
function fakeLight(answers: { plan?: string; gaps?: string; notes?: (prompt: string) => string | null }) {
  const calls: string[] = [];
  const light: Light = async (instructions, prompt) => {
    calls.push(instructions === PLAN_INSTRUCTIONS ? 'plan' : instructions === GAPS_INSTRUCTIONS ? 'gaps' : instructions === NOTES_INSTRUCTIONS ? 'notes' : '?');
    if (instructions === PLAN_INSTRUCTIONS) return answers.plan ?? null;
    if (instructions === GAPS_INSTRUCTIONS) return answers.gaps ?? null;
    return answers.notes ? answers.notes(prompt) : '- Uma afirmação que ajuda a responder.';
  };
  return { light, calls };
}

const base = { deadline: NOW + 120_000 };

describe('research pipeline', () => {
  it('reads the JSON inside a chatty reply and the notes of a page', () => {
    expect(jsonObject('Claro! ```json\n{"queries": ["a"]}\n```')).toEqual({ queries: ['a'] });
    expect(jsonObject('sem json')).toBeNull();
    expect(parseNotes('- A Selic subiu 0,5 ponto, para 15,25%.\n2. O IPCA de novembro foi 0,4%.\n- curta\nNADA')).toEqual([
      'A Selic subiu 0,5 ponto, para 15,25%.',
      'O IPCA de novembro foi 0,4%.',
    ]);
    expect(parseNotes('NADA')).toEqual([]);
  });

  it('picks pages round-robin over the queries, without repeats and at most two per site', () => {
    expect(canonical('https://A.com/x/?utm_source=t&id=2#top')).toBe('https://a.com/x?id=2');
    const lists = [
      [hit('https://a.com/1'), hit('https://a.com/2'), hit('https://a.com/3')],
      [hit('https://a.com/1?utm_source=x'), hit('https://b.com/1')],
    ];
    expect(pickHits(lists, 10).map((h) => h.url)).toEqual(['https://a.com/1', 'https://a.com/2', 'https://b.com/1']);
    expect(pickHits(lists, 1).map((h) => h.url)).toEqual(['https://a.com/1']);
  });

  it('plans, searches every query, reads the best pages and numbers the sources with their notes', async () => {
    const { provider, searches, reads } = fakeProvider({
      'selic dezembro 2026': [hit('https://a.com/1'), hit('https://b.com/1')],
      'copom inflação expectativas': [hit('https://c.com/1'), hit('https://a.com/1')],
    });
    const { light, calls } = fakeLight({
      plan: '{"queries": ["selic dezembro 2026", "copom inflação expectativas"], "questions": ["Quanto subiu?", "Por quê?"]}',
      notes: (p) => (p.includes('b.com') ? 'NADA' : '- A Selic subiu meio ponto em dezembro.'),
    });
    const r = await deepSearch({ question: 'Por que a Selic subiu?', depth: 'standard', days: 30, news: true, ...base }, { provider, light, now: () => NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(searches.map((s) => s.query)).toEqual(['selic dezembro 2026', 'copom inflação expectativas']);
    expect(searches[0].opts).toMatchObject({ news: true, since: NOW - 30 * 86_400_000, highlightsFor: 'Por que a Selic subiu?' });
    expect(reads).toEqual([['https://a.com/1', 'https://c.com/1', 'https://b.com/1']]);
    expect(calls.filter((c) => c === 'notes')).toHaveLength(3);
    // b.com had nothing useful: left out, and the numbers stay in reading order.
    expect(r.dossier.sources.map((s) => [s.n, s.url])).toEqual([
      [1, 'https://a.com/1'],
      [2, 'https://c.com/1'],
    ]);
    expect(r.dossier.notes[1]).toEqual(['A Selic subiu meio ponto em dezembro.']);
    expect(r.dossier.shortcuts).toEqual([]);

    const text = dossierText(r.dossier);
    expect(text).toContain('[S1] Título https://a.com/1 — a.com');
    expect(text).toContain('- A Selic subiu meio ponto em dezembro.');
    expect(text).toContain('Cite cada afirmação com o número da fonte');
  });

  it('runs without a light model on the passages the provider returned', async () => {
    const { provider, reads } = fakeProvider({ 'O que é o Drex?': [hit('https://a.com/1', ['O Drex é a plataforma do Banco Central.'])] });
    const r = await deepSearch({ question: 'O que é o Drex?', depth: 'deep', ...base }, { provider, now: () => NOW });
    expect(r.ok && r.dossier.notes[1]).toEqual(['O Drex é a plataforma do Banco Central.']);
    expect(r.ok && r.dossier.shortcuts).toEqual(['sem modelo leve: sem plano nem notas, só os trechos das páginas']);
    expect(reads).toEqual([]);
  });

  it('falls back to the passages when reading fails, and fails only when every search does', async () => {
    const { provider } = fakeProvider({ q: [hit('https://a.com/1')] }, { failRead: true });
    const { light } = fakeLight({ plan: '{"queries": ["q"]}' });
    const r = await deepSearch({ question: 'Pergunta', depth: 'standard', ...base }, { provider, light, now: () => NOW });
    expect(r.ok && r.dossier.notes[1]).toEqual(['Trecho de https://a.com/1']);
    expect(r.ok && r.dossier.shortcuts[0]).toContain('sem crédito');

    const none = fakeProvider({});
    expect(await deepSearch({ question: 'Pergunta', depth: 'quick', ...base }, { provider: none.provider, now: () => NOW })).toEqual({
      ok: false,
      reason: 'Não consegui falar com a Exa agora.',
    });
  });

  it('goes for a second round on what is missing, only in deep', async () => {
    const { provider, searches } = fakeProvider({ q1: [hit('https://a.com/1')], 'o que falta': [hit('https://b.com/1')] });
    const { light, calls } = fakeLight({ plan: '{"queries": ["q1"], "questions": ["Quanto?", "Quando?"]}', gaps: '{"queries": ["o que falta"]}' });
    const r = await deepSearch({ question: 'Pergunta', depth: 'deep', ...base }, { provider, light, now: () => NOW });
    expect(searches.map((s) => s.query)).toEqual(['q1', 'o que falta']);
    expect(calls).toContain('gaps');
    expect(r.ok && r.dossier.sources.map((s) => s.url)).toEqual(['https://a.com/1', 'https://b.com/1']);
    expect(r.ok && r.dossier.queries).toEqual(['q1', 'o que falta']);
  });

  it('wraps up with the passages when time is short', async () => {
    let now = NOW;
    const { provider, reads } = fakeProvider({ Pergunta: [hit('https://a.com/1')] });
    const light: Light = async () => {
      now += 200_000;
      return null;
    };
    const r = await deepSearch({ question: 'Pergunta', depth: 'standard', ...base }, { provider, light, now: () => now });
    expect(reads).toEqual([]);
    expect(r.ok && r.dossier.notes[1]).toEqual(['Trecho de https://a.com/1']);
  });

  it('cuts a long dossier by its last sources', () => {
    const sources = Array.from({ length: 30 }, (_, i) => ({ n: i + 1, url: `https://s${i}.com`, title: `Fonte ${i}`, site: `s${i}.com` }));
    const notes = Object.fromEntries(sources.map((s) => [s.n, Array.from({ length: 8 }, () => 'x'.repeat(100))]));
    const text = dossierText({ question: 'Q', depth: 'deep', queries: ['q'], found: 40, sources, notes, shortcuts: [] });
    expect(text.length).toBeLessThanOrEqual(DOSSIER_CHARS);
    expect(text).toContain('[S1] Fonte 0');
    expect(text).toContain('cortadas por tamanho');
    expect(text).not.toContain('[S30]');
  });
});
