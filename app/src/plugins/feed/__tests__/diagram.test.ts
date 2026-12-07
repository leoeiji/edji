import { DIAGRAM_LIMITS, diagramText, forwardEdges, levels, parseDiagram, type Diagram } from '../diagram';

const n = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), ...extra });
const ok = (v: Record<string, unknown>): Diagram => {
  const r = parseDiagram(v);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};
const reason = (v: Record<string, unknown>) => {
  const r = parseDiagram(v);
  return r.ok ? null : r.reason;
};

describe('parseDiagram', () => {
  it('reads a flow and links the boxes in order when there are no arrows', () => {
    const d = ok({ layout: 'flow', title: 'Como a Selic chega no crédito', note: 'O juro alto trava o crédito.', nodes: [n('a'), n('b'), n('c')] });
    expect(d.edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ]);
    expect(d.title).toBe('Como a Selic chega no crédito');
    expect(d.note).toBe('O juro alto trava o crédito.');
  });

  it('keeps kind, focus and detail, turns the old tones into focus and drops what a layout does not use', () => {
    const d = ok({ layout: 'flow', nodes: [n('a', { tone: 'good', detail: 'sobe', column: 2, parent: 'x', zone: 'z', tag: 'API' }), n('b', { kind: 'store', tone: 'bad' }), n('c', { kind: 'roxo' })] });
    expect(d.nodes).toEqual([{ id: 'a', label: 'A', detail: 'sobe', focus: true }, { id: 'b', label: 'B', kind: 'store', tone: 'bad' }, { id: 'c', label: 'C' }]);
  });

  it('keeps arrow styles and labels', () => {
    const d = ok({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b', label: 'chama', style: 'net' }] });
    expect(d.edges).toEqual([{ from: 'a', to: 'b', label: 'chama', style: 'net' }]);
  });

  it('explains what is wrong in Portuguese', () => {
    expect(reason({ layout: 'mapa', nodes: [] })).toMatch(/flow, cycle, tree, compare, quadrant, steps, waterfall ou architecture/);
    expect(reason({ layout: 'flow', nodes: [n('a')] })).toMatch(/de 2 a 9 nodes/);
    expect(reason({ layout: 'cycle', nodes: [n('a'), n('b')] })).toMatch(/de 3 a 6/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('a')] })).toBe('id repetido: a');
    expect(reason({ layout: 'flow', nodes: [n('a'), { id: 'b', label: 'x'.repeat(DIAGRAM_LIMITS.label + 1) }] })).toMatch(/label de até 28.*detail/);
    expect(reason({ layout: 'flow', nodes: [n('a', { detail: 'x'.repeat(41) }), n('b')] })).toMatch(/detail do node a passa de 40/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'z' }] })).toMatch(/não existe/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b', label: 'um rótulo comprido demais' }] })).toMatch(/até 14/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }] })).toMatch(/repetida/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] })).toMatch(/use cycle/);
    expect(reason({ layout: 'flow', nodes: [n('a', { focus: true }), n('b', { focus: true }), n('c', { focus: true })] })).toMatch(/no máximo 2 nodes em foco/);
    expect(reason({ layout: 'tree', nodes: [n('a'), n('b')] })).toMatch(/exatamente um node sem parent/);
    expect(reason({ layout: 'tree', nodes: [n('a'), n('b', { parent: 'z' })] })).toMatch(/parent z/);
    expect(reason({ layout: 'compare', nodes: [n('a', { column: 0 }), n('b', { column: 0 })] })).toMatch(/2 ou 3 colunas/);
    expect(reason({ layout: 'compare', nodes: [n('a', { column: 0 }), n('b', { column: 5 })] })).toMatch(/column de 0 a 2/);
  });

  it('refuses more boxes side by side than fit on a phone', () => {
    const nodes = [n('r'), n('a', { parent: 'r' }), n('b', { parent: 'r' }), n('c', { parent: 'r' }), n('d', { parent: 'r' })];
    expect(reason({ layout: 'tree', nodes })).toMatch(/lado a lado/);
  });

  it('reads an architecture with zones, tags and arrows back', () => {
    const d = ok({
      layout: 'architecture',
      zones: [
        { id: 'app', label: 'Aparelho' },
        { id: 'web', label: 'Nuvem' },
      ],
      nodes: [n('a', { zone: 'app', tag: 'RN' }), n('b', { zone: 'web', tag: 'API', kind: 'external' })],
      edges: [
        { from: 'a', to: 'b', style: 'net' },
        { from: 'b', to: 'a', style: 'async' },
      ],
    });
    expect(d.zones).toHaveLength(2);
    expect(d.nodes[0]).toEqual({ id: 'a', label: 'A', zone: 'app', tag: 'RN' });
    const zoned = { layout: 'architecture', zones: [{ id: 'app', label: 'Aparelho' }], edges: [{ from: 'a', to: 'b' }] };
    expect(reason({ ...zoned, nodes: [n('a', { zone: 'app' }), n('b')] })).toMatch(/todo node diz a sua zone/);
    expect(reason({ ...zoned, nodes: [n('a', { zone: 'app' }), n('b', { zone: 'x' })] })).toMatch(/zone x do node b não existe/);
    expect(reason({ layout: 'architecture', nodes: [n('a'), n('b')] })).toMatch(/precisa de edges/);
    expect(reason({ layout: 'architecture', nodes: [n('a', { tag: 'MUITOLONGO' }), n('b')], edges: [{ from: 'a', to: 'b' }] })).toMatch(/tag/);
  });

  it('reads quadrant, steps, waterfall and a labeled cycle', () => {
    const q = ok({ layout: 'quadrant', axes: { x: ['barato', 'caro'], y: ['raro', 'comum'] }, nodes: [n('a', { x: 0.2, y: 0.9 }), n('b', { x: 1, y: 0 })] });
    expect(q.axes).toEqual({ x: ['barato', 'caro'], y: ['raro', 'comum'] });
    expect(reason({ layout: 'quadrant', nodes: [n('a', { x: 0.2, y: 0.9 }), n('b', { x: 1, y: 0 })] })).toMatch(/axes/);
    expect(reason({ layout: 'quadrant', axes: { x: ['a', 'b'], y: ['c', 'd'] }, nodes: [n('a', { x: 2, y: 0 }), n('b', { x: 1, y: 0 })] })).toMatch(/x e y de 0 a 1/);
    expect(ok({ layout: 'steps', nodes: [n('a'), n('b')] }).edges).toEqual([]);
    const w = ok({ layout: 'waterfall', nodes: [n('a', { value: 100 }), n('b', { value: -30 }), n('c', { total: true })] });
    expect(w.nodes.map((x) => [x.value, x.total])).toEqual([
      [100, undefined],
      [-30, undefined],
      [undefined, true],
    ]);
    expect(reason({ layout: 'waterfall', nodes: [n('a', { total: true }), n('b', { value: 1 })] })).toMatch(/primeiro node/);
    expect(reason({ layout: 'waterfall', nodes: [n('a', { value: 1 }), n('b')] })).toMatch(/value/);
    const c = ok({ layout: 'cycle', nodes: [n('a'), n('b'), n('c')], edges: [{ from: 'c', to: 'a', label: 'recomeça' }] });
    expect(c.edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a', label: 'recomeça' },
    ]);
  });
});

describe('rows', () => {
  it('puts branches side by side and meets them again below', () => {
    const edges = [
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c' },
      { from: 'b', to: 'd' },
      { from: 'c', to: 'd' },
    ];
    expect(levels([n('a'), n('b'), n('c'), n('d')], edges)!.map((r) => r.map((x) => x.id))).toEqual([['a'], ['b', 'c'], ['d']]);
  });

  it('returns null on a loop, and forwardEdges drops the arrows back', () => {
    const edges = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
    ];
    expect(levels([n('a'), n('b'), n('c')], edges)).toBeNull();
    expect(forwardEdges([n('a'), n('b'), n('c')], edges)).toEqual(edges.slice(0, 2));
  });
});

describe('diagramText', () => {
  it('says each layout in words', () => {
    expect(diagramText(ok({ layout: 'flow', title: 'Juros', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b', label: 'encarece' }] }))).toBe('Juros: A leva a B (encarece).');
    expect(diagramText(ok({ layout: 'cycle', nodes: [n('a'), n('b'), n('c')] }))).toBe('A, depois B, depois C, e volta para A.');
    expect(diagramText(ok({ layout: 'tree', nodes: [n('r'), n('a', { parent: 'r', detail: 'x' })] }))).toBe('R inclui A (x).');
    expect(diagramText(ok({ layout: 'compare', nodes: [n('a', { column: 0 }), n('b', { column: 1 })] }))).toBe('A; versus B.');
    expect(diagramText(ok({ layout: 'steps', nodes: [n('a'), n('b')], note: 'Fim.' }))).toBe('1. A; 2. B. Fim.');
    expect(diagramText(ok({ layout: 'waterfall', nodes: [n('a', { value: 1000 }), n('b', { value: -250.5 }), n('c', { total: true })] }))).toBe('A: 1.000; B: −250,5; C: 749,5.');
    expect(diagramText(ok({ layout: 'quadrant', axes: { x: ['barato', 'caro'], y: ['raro', 'comum'] }, nodes: [n('a', { x: 0.9, y: 0.1 }), n('b', { x: 0, y: 1 })] }))).toBe(
      'A: caro, raro; B: barato, comum.',
    );
    expect(
      diagramText(ok({ layout: 'architecture', zones: [{ id: 'z', label: 'Nuvem' }], nodes: [n('a', { zone: 'z' }), n('b', { zone: 'z' })], edges: [{ from: 'a', to: 'b' }] })),
    ).toBe('Nuvem: A, B. A leva a B.');
  });
});
