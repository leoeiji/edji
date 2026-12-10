import { PROPOSAL, proposalSurface } from '../cards';
import type { Routine } from '../types';

const routine = {
  id: 'r1',
  name: 'Modo silencioso na reunião',
  enabled: true,
  trigger: { kind: 'time', at: '09:00', days: [1, 2, 3, 4, 5] },
  steps: [],
  actions: [{ kind: 'notify', text: 'Oi' }],
  examples: [],
  createdBy: 'agent',
  createdAt: 0,
  updatedAt: 0,
  lastRunAt: null,
} as unknown as Routine;

describe('proposal card', () => {
  it('builds a valid surface from a chain routine', () => {
    const s = proposalSurface(routine, false, { placeName: () => undefined });
    const node = s.components.find((c) => c.id === 'proposal') as unknown as { props: { steps: unknown[]; total: number } };
    expect(PROPOSAL.validate(node.props)).toMatchObject({ routineId: 'r1', total: 1 });
    expect(node.props.total).toBe(1);
    expect(node.props.steps.length).toBe(2);
  });

  it('refuses a bad id', () => {
    expect(typeof PROPOSAL.validate({ routineId: '../x', name: 'a', trigger: '', steps: [], total: 0 })).toBe('string');
  });
});
