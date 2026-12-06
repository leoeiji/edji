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
    expect(parsePostDraft({ ...base, blocks: [{ kind: 'video' }] })).toEqual({ ok: false, reason: 'O bloco 1 (video) está fora do formato.' });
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
    ];
    const r = parsePostDraft({ ...base, blocks });
    expect(r.ok && r.value.blocks.map((b) => b.kind)).toEqual(blocks.map((b) => b.kind));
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
  });
});
