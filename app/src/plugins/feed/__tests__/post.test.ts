import { POST_ERRORS, parsePostDraft, postText, safeUrl, scaleChart } from '../post';

const base = {
  topic: 'Mercado',
  title: 'PETR4 sobe 3% com o dividendo',
  summary: 'A ação fechou a R$ 38,20 depois do anúncio.',
  blocks: [{ kind: 'text', text: 'A Petrobras anunciou dividendos extraordinários.' }],
};

describe('parsePostDraft', () => {
  it('accepts a minimal post and fills the optional parts', () => {
    const r = parsePostDraft(base);
    expect(r).toEqual({ ok: true, value: { ...base, thumb: null, featured: false, facts: [], sources: [] } });
  });

  it('explains in Portuguese what is missing', () => {
    expect(parsePostDraft(null)).toEqual({ ok: false, reason: POST_ERRORS.notObject });
    expect(parsePostDraft({ ...base, topic: '' })).toEqual({ ok: false, reason: POST_ERRORS.topic });
    expect(parsePostDraft({ ...base, blocks: [] })).toEqual({ ok: false, reason: POST_ERRORS.blocks });
    expect(parsePostDraft({ ...base, blocks: [{ kind: 'video' }] })).toEqual({
      ok: false,
      reason: 'Nada publicado. Corrija e chame de novo: bloco 1 (video): kind video não existe; use text, heading, numbers, table, list, callout, quote, timeline, chart, image ou diagram.',
    });
  });

  it('drops a bad thumbnail or source but keeps the post', () => {
    const r = parsePostDraft({ ...base, thumb: { kind: 'image', url: 'http://inseguro.com/x.jpg' }, sources: [{ title: 'x', url: 'javascript:alert(1)' }] });
    expect(r.ok && r.value.thumb).toBeNull();
    expect(r.ok && r.value.sources).toEqual([]);
  });

  it('only features a post with a picture', () => {
    expect(parsePostDraft({ ...base, featured: true })).toEqual({ ok: false, reason: POST_ERRORS.featured });
    const r = parsePostDraft({ ...base, featured: true, thumb: { kind: 'image', url: 'https://img.exemplo.com/a.jpg' } });
    expect(r.ok && r.value.featured).toBe(true);
  });

  it('reads every block kind', () => {
    const blocks = [
      { kind: 'heading', text: 'Hoje' },
      { kind: 'numbers', items: [{ label: 'Máx', value: '27°' }] },
      { kind: 'table', rows: [{ label: 'PETR4', value: '+3,2%', tone: 'good' }] },
      { kind: 'list', numbered: true, items: [{ title: 'Artigo', url: 'https://medium.com/a' }] },
      { kind: 'callout', title: 'Chuva às 17h', text: 'Leve guarda-chuva.', tone: 'bad' },
      { kind: 'quote', text: 'Vamos pagar mais.', by: 'CEO' },
      { kind: 'timeline', items: [{ when: '10h', text: 'Reunião' }] },
      { kind: 'chart', values: [30, 32, 31, 35] },
      { kind: 'image', url: 'https://img.exemplo.com/b.jpg', caption: 'Plataforma' },
      { kind: 'diagram', layout: 'flow', nodes: [{ id: 'a', label: 'Selic' }, { id: 'b', label: 'Crédito' }] },
    ];
    const r = parsePostDraft({ ...base, blocks });
    expect(r.ok && r.value.blocks.map((b) => b.kind)).toEqual(blocks.map((b) => b.kind));
  });
});

describe('publishing on the first try (ADR 0032)', () => {
  it('lists every problem of every block at once, with the sizes', () => {
    const r = parsePostDraft({
      ...base,
      blocks: [
        { kind: 'table', rows: [{ label: 'Limite inferior', value: '41,6% → 67,2% (agosto de 2026)' }, { label: 'Zeros' }] },
        { kind: 'text', text: 'Ok.' },
        { kind: 'numbers', items: [{ label: 'Zeros checados na reta crítica', value: '10 trilhões' }] },
      ],
    });
    expect(r.ok).toBe(false);
    const reason = r.ok ? '' : r.reason;
    expect(reason).toContain('bloco 1 (table): linha 1: value tem 30 caracteres, e o máximo é 24; linha 2: falta value');
    expect(reason).toContain('bloco 3 (numbers): item 1: label tem 30 caracteres, e o máximo é 24');
    expect(reason).not.toContain('bloco 2');
  });

  it('takes tables with longer labels and details, and splits numbers into strips', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ label: `Item ${i}`, value: `${i}%` }));
    const r = parsePostDraft({
      ...base,
      blocks: [
        { kind: 'numbers', items },
        { kind: 'table', rows: [{ label: 'Proporção de zeros na reta crítica (limite)', value: '67,2%', detail: 'subiu de 41,6% em agosto, segundo o preprint' }] },
      ],
    });
    expect(r.ok && r.value.blocks.map((b) => (b.kind === 'numbers' ? b.items.length : b.kind))).toEqual([4, 3, 'table']);
  });

  it('takes a long explanatory post', () => {
    const blocks = Array.from({ length: 40 }, (_, i) => (i % 5 === 0 ? { kind: 'heading', text: `Parte ${i / 5 + 1}` } : { kind: 'text', text: 'Uma frase que explica. '.repeat(80).trim() }));
    expect(parsePostDraft({ ...base, blocks }).ok).toBe(true);
  });
});

describe('diagrams and citations (ADR 0031)', () => {
  const long = 'x'.repeat(300);
  const src = (i: number) => ({ title: `Fonte ${i}`, url: `https://fonte${i}.com/a` });

  it('says what is wrong with a diagram', () => {
    const r = parsePostDraft({ ...base, blocks: [{ kind: 'diagram', layout: 'flow', nodes: [{ id: 'a', label: 'A' }] }] });
    expect(r).toEqual({ ok: false, reason: 'Nada publicado. Corrija e chame de novo: bloco 1 (diagram): um flow tem de 2 a 9 nodes.' });
  });

  it('renumbers cites when a bad source is dropped', () => {
    const r = parsePostDraft({
      ...base,
      blocks: [{ kind: 'text', text: long, cite: [1, 3] }, { kind: 'callout', title: 'Atenção', text: 'Curto.', cite: [2] }],
      sources: [src(1), { title: 'ruim', url: 'http://inseguro.com' }, src(3)],
    });
    expect(r.ok && r.value.sources.map((s) => s.title)).toEqual(['Fonte 1', 'Fonte 3']);
    expect(r.ok && r.value.blocks).toEqual([{ kind: 'text', text: long, cite: [1, 2] }, { kind: 'callout', title: 'Atenção', text: 'Curto.' }]);
  });

  it('refuses a cite past the sources sent', () => {
    const r = parsePostDraft({ ...base, blocks: [{ kind: 'text', text: 'Curto.', cite: [4] }], sources: [src(1)] });
    expect(r).toEqual({ ok: false, reason: 'O bloco 1 cita a fonte 4, mas o post tem 1 fonte.' });
  });

  it('sends back long text with sources and no cite, and lets a short or sourceless post through', () => {
    expect(parsePostDraft({ ...base, blocks: [{ kind: 'text', text: long }], sources: [src(1)] })).toEqual({ ok: false, reason: POST_ERRORS.uncited });
    expect(parsePostDraft({ ...base, blocks: [{ kind: 'text', text: long }] }).ok).toBe(true);
    expect(parsePostDraft({ ...base, sources: [src(1)] }).ok).toBe(true);
    expect(parsePostDraft({ ...base, blocks: [{ kind: 'text', text: long, cite: [1] }, { kind: 'text', text: long }], sources: [src(1)] }).ok).toBe(true);
  });
});

describe('helpers', () => {
  it('scales a chart from the lowest to the highest value', () => {
    expect(scaleChart([10, 20, 30])).toEqual([0.08, 0.54, 1]);
    expect(scaleChart([5, 5, 5])).toEqual([0.5, 0.5, 0.5]);
    expect(scaleChart([1, 2])).toBeNull();
  });

  it('only takes https links', () => {
    expect(safeUrl('https://exemplo.com/a')).toBe('https://exemplo.com/a');
    expect(safeUrl('http://exemplo.com/a')).toBeNull();
  });

  it('turns a post into text to listen to or ask about', () => {
    expect(postText({ ...base, blocks: [{ kind: 'timeline', items: [{ when: '10h', text: 'Reunião' }] }] })).toBe(
      'PETR4 sobe 3% com o dividendo.\nA ação fechou a R$ 38,20 depois do anúncio.\n10h: Reunião.',
    );
    const diagram = { kind: 'diagram' as const, layout: 'flow' as const, nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };
    expect(postText({ ...base, blocks: [diagram] })).toContain('A leva a B.');
  });
});
