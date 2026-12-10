import { layoutGraph, TRIGGER_ID } from '../graph/layout';
import type { Graph } from '../types';

const chain: Graph = {
  start: 'a',
  nodes: [
    { id: 'a', kind: 'notify', text: 'a', next: 'b' },
    { id: 'b', kind: 'notify', text: 'b' },
  ],
};

describe('layoutGraph', () => {
  it('stacks a chain under the trigger, centered, with one wire between each pair', () => {
    const l = layoutGraph(chain, 390);
    const at = Object.fromEntries(l.nodes.map((n) => [n.id, n]));
    expect(at[TRIGGER_ID].y).toBeLessThan(at.a.y);
    expect(at.a.y).toBeLessThan(at.b.y);
    expect(at.a.x + at.a.w / 2).toBeCloseTo(195, 0);
    expect(l.wires.map((w) => [w.from, w.to])).toEqual([[TRIGGER_ID, 'a'], ['a', 'b']]);
    expect(l.width).toBe(390);
  });

  it('puts the two exits of a condition side by side and keeps a lane for the edge that skips a row', () => {
    const g: Graph = {
      start: 'c',
      nodes: [
        { id: 'c', kind: 'condition', mode: 'all', rows: [{ field: { ref: 'input.notification_title' }, type: 'text', op: 'contains', value: 'x' }], branches: { true: 'mid', false: 'end' } },
        { id: 'mid', kind: 'notify', text: 'm', next: 'end' },
        { id: 'end', kind: 'notify', text: 'e' },
      ],
    };
    const l = layoutGraph(g, 390);
    const at = Object.fromEntries(l.nodes.map((n) => [n.id, n]));
    // `end` is two rows below `c`; `mid` sits in the row between, left of the lane the skipping edge keeps.
    expect(at.end.y).toBeGreaterThan(at.mid.y);
    const skip = l.wires.find((w) => w.from === 'c' && w.to === 'end')!;
    const laneX = skip.points[1][0];
    expect(laneX).toBeGreaterThan(at.mid.x + at.mid.w);
    expect(skip.label).toBe('Falso');
    // Nothing is drawn over a node: the lane x is outside every node of the row it crosses.
    expect(at.mid.x + at.mid.w).toBeLessThanOrEqual(laneX);
  });

  it('widens the canvas when a row has many nodes', () => {
    const g: Graph = {
      start: 's',
      nodes: [
        { id: 's', kind: 'switch', value: { ref: 'input.notification_title' }, cases: ['a', 'b', 'c', 'd'], branches: { case_0: 'n0', case_1: 'n1', case_2: 'n2', case_3: 'n3', default: null } },
        ...[0, 1, 2, 3].map((i) => ({ id: `n${i}`, kind: 'notify' as const, text: 'x' })),
      ],
    };
    expect(layoutGraph(g, 390).width).toBeGreaterThan(390);
  });
});
