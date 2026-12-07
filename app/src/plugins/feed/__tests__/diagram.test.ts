import { DIAGRAM_LIMITS, diagramText, layoutDiagram, levels, parseDiagram, type Diagram } from '../diagram';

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
    const d = ok({ layout: 'flow', title: 'Como a Selic chega no crédito', nodes: [n('a'), n('b'), n('c')] });
    expect(d.edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ]);
    expect(d.title).toBe('Como a Selic chega no crédito');
  });

  it('keeps tone and detail, drops what a layout does not use', () => {
    const d = ok({ layout: 'flow', nodes: [n('a', { tone: 'good', detail: 'sobe', column: 2, parent: 'x' }), n('b', { tone: 'roxo' })] });
    expect(d.nodes).toEqual([{ id: 'a', label: 'A', detail: 'sobe', tone: 'good' }, { id: 'b', label: 'B' }]);
  });

  it('explains what is wrong in Portuguese', () => {
    expect(reason({ layout: 'mapa', nodes: [] })).toMatch(/flow, cycle, tree ou compare/);
    expect(reason({ layout: 'flow', nodes: [n('a')] })).toMatch(/de 2 a 8 nodes/);
    expect(reason({ layout: 'cycle', nodes: [n('a'), n('b')] })).toMatch(/de 3 a 6/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('a')] })).toBe('id repetido: a');
    expect(reason({ layout: 'flow', nodes: [n('a'), { id: 'b', label: 'x'.repeat(DIAGRAM_LIMITS.label + 1) }] })).toMatch(/label/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'z' }] })).toMatch(/não existe/);
    expect(reason({ layout: 'flow', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] })).toMatch(/use cycle/);
    expect(reason({ layout: 'tree', nodes: [n('a'), n('b')] })).toMatch(/exatamente um node sem parent/);
    expect(reason({ layout: 'tree', nodes: [n('a'), n('b', { parent: 'z' })] })).toMatch(/parent z/);
    expect(reason({ layout: 'compare', nodes: [n('a', { column: 0 }), n('b', { column: 0 })] })).toMatch(/2 ou 3 colunas/);
    expect(reason({ layout: 'compare', nodes: [n('a', { column: 0 }), n('b', { column: 5 })] })).toMatch(/column de 0 a 2/);
  });

  it('refuses more boxes side by side than fit on a phone', () => {
    const nodes = [n('r'), n('a', { parent: 'r' }), n('b', { parent: 'r' }), n('c', { parent: 'r' }), n('d', { parent: 'r' })];
    expect(reason({ layout: 'tree', nodes })).toMatch(/lado a lado/);
  });
});

describe('layout', () => {
  it('puts branches side by side and meets them again below', () => {
    const edges = [
      { from: 'a', to: 'b', label: 'sim' },
      { from: 'a', to: 'c', label: 'não' },
      { from: 'b', to: 'd' },
      { from: 'c', to: 'd' },
    ];
    const rows = levels([n('a'), n('b'), n('c'), n('d')], edges)!;
    expect(rows.map((r) => r.nodes.map((x) => x.id))).toEqual([['a'], ['b', 'c'], ['d']]);
    expect(rows[1].arrowLabels).toEqual(['sim', 'não']);
  });

  it('places a box below the lowest box that leads to it', () => {
    const rows = levels([n('a'), n('b'), n('c')], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'a', to: 'c' }])!;
    expect(rows.map((r) => r.nodes.map((x) => x.id))).toEqual([['a'], ['b'], ['c']]);
  });

  it('returns null on a loop', () => {
    expect(levels([n('a'), n('b')], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }])).toBeNull();
  });

  it('draws a cycle as one column that loops back, and a comparison as columns', () => {
    const cycle = layoutDiagram(ok({ layout: 'cycle', nodes: [n('a'), n('b'), n('c')] }));
    expect(cycle).toEqual(expect.objectContaining({ kind: 'rows', loopsTo: 'A' }));
    const cmp = layoutDiagram(ok({ layout: 'compare', nodes: [n('x', { column: 1 }), n('a', { column: 0 }), n('y', { column: 1 })] }));
    expect(cmp.kind === 'columns' && cmp.columns.map((c) => c.map((x) => x.id))).toEqual([['a'], ['x', 'y']]);
  });

  it('builds a tree from parents', () => {
    const d = ok({ layout: 'tree', nodes: [n('r'), n('a', { parent: 'r' }), n('b', { parent: 'r' }), n('c', { parent: 'a' })] });
    const l = layoutDiagram(d);
    expect(l.kind === 'rows' && l.rows.map((r) => r.nodes.map((x) => x.id))).toEqual([['r'], ['a', 'b'], ['c']]);
  });
});

describe('diagramText', () => {
  it('says each layout in words', () => {
    expect(diagramText(ok({ layout: 'flow', title: 'Juros', nodes: [n('a'), n('b')], edges: [{ from: 'a', to: 'b', label: 'encarece' }] }))).toBe('Juros: A leva a B (encarece).');
    expect(diagramText(ok({ layout: 'cycle', nodes: [n('a'), n('b'), n('c')] }))).toBe('A, depois B, depois C, e volta para A.');
    expect(diagramText(ok({ layout: 'tree', nodes: [n('r'), n('a', { parent: 'r', detail: 'x' })] }))).toBe('R inclui A (x).');
    expect(diagramText(ok({ layout: 'compare', nodes: [n('a', { column: 0 }), n('b', { column: 1 })] }))).toBe('A; versus B.');
  });
});
