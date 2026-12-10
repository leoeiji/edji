import { fieldsOf, flowOf, pathLabel, replaceNode } from '../graph/flow';
import type { Graph, Trigger } from '../types';

const trigger: Trigger = { kind: 'notification', packageName: 'com.x', appLabel: 'X' };

const graph: Graph = {
  start: 'urgente',
  nodes: [
    { id: 'urgente', kind: 'condition', mode: 'all', rows: [{ field: { ref: 'input.notification_title' }, type: 'text', op: 'contains', value: 'urgente' }], branches: { true: 'avisar', false: 'fim' } },
    { id: 'avisar', kind: 'notify', text: 'Oi', next: 'fim' },
    { id: 'fim', kind: 'stop' },
  ],
};

describe('flowOf', () => {
  it('lists the paths of a choice and shows a meeting node once', () => {
    const [first] = flowOf(graph);
    expect(first.node.id).toBe('urgente');
    expect(first.paths.map((p) => p.label)).toEqual(['Verdadeiro', 'Falso']);
    const yes = first.paths[0].items;
    expect(yes.map((i) => [i.node.id, Boolean(i.again)])).toEqual([['avisar', false], ['fim', false]]);
    expect(first.paths[1].items.map((i) => [i.node.id, Boolean(i.again)])).toEqual([['fim', true]]);
  });

  it('labels the exits of a switch by its cases', () => {
    const node = { id: 's', kind: 'switch' as const, value: { ref: 'input.notification_title' }, cases: ['pix', 'boleto'] };
    expect(pathLabel(node, 'case_1')).toBe('boleto');
    expect(pathLabel(node, 'default')).toBe('Outros');
  });
});

describe('fieldsOf', () => {
  it('offers the trigger fields and what the nodes before produce, with their types', () => {
    const g: Graph = {
      start: 'n',
      nodes: [
        { id: 'n', kind: 'number', input: { text: { ref: 'input.notification_message' } }, format: 'pt-BR', next: 'h' },
        { id: 'h', kind: 'http', method: 'GET', url: 'https://example.com' },
      ],
    };
    const fields = fieldsOf(g, trigger);
    expect(fields.find((f) => f.ref === 'input.notification_title')?.label).toBe('título');
    expect(fields.find((f) => f.ref === 'n.output.value')?.type).toBe('number');
    expect(fields.find((f) => f.ref === 'h.output.status')?.type).toBe('number');
  });
});

describe('replaceNode', () => {
  it('changes one node and leaves the rest', () => {
    const next = replaceNode(graph, { id: 'avisar', kind: 'notify', text: 'Outro', next: 'fim' });
    expect(next.nodes.map((n) => (n.kind === 'notify' ? n.text : n.id))).toEqual(['urgente', 'Outro', 'fim']);
    expect(graph.nodes[1]).toMatchObject({ text: 'Oi' });
  });
});
