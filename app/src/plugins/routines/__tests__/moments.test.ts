import { parseRoutineDraft } from '../schema';
import { MORNING_BRIEF_NAME, SYSTEM_ROUTINES, SYSTEM_ROUTINE_NAMES, ensureSystemRoutines, type MomentsBackend } from '../moments';
import { describeTestCase } from '../tools';
import type { Routine } from '../types';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));

const stored = (r: Partial<Routine>): Routine => ({
  ...SYSTEM_ROUTINES[0],
  id: 'r1',
  enabled: true,
  createdBy: 'edji',
  createdAt: 0,
  updatedAt: 0,
  lastRunAt: null,
  ...r,
});

const backendWith = (routines: Routine[]): MomentsBackend => ({
  listRoutines: jest.fn(async () => routines),
  saveEdjiRoutine: jest.fn(async (draft) => stored({ ...draft, id: `new-${draft.name}` })),
  deleteRoutine: jest.fn(async () => true),
});

describe('system routines (ADR 0030)', () => {
  it('are valid routines that publish in the Feed every day at a chosen time', () => {
    for (const r of SYSTEM_ROUTINES) {
      expect(parseRoutineDraft(r, { placeIds: [], tools: [] }).ok).toBe(true);
      expect(r.trigger).toEqual(expect.objectContaining({ kind: 'time', days: [1, 2, 3, 4, 5, 6, 7] }));
      expect(r.actions[0]).toEqual(expect.objectContaining({ kind: 'ask_agent', reply: 'feed' }));
    }
    expect(SYSTEM_ROUTINE_NAMES).toEqual(['Resumo da manhã', 'Fim do dia']);
  });

  it('creates the missing ones once, as routines of the Edji', async () => {
    const empty = backendWith([]);
    expect(await ensureSystemRoutines(empty)).toHaveLength(2);
    expect(empty.saveEdjiRoutine).toHaveBeenCalledWith(SYSTEM_ROUTINES[0]);

    const again = backendWith([stored({ name: 'Resumo da manhã' }), stored({ id: 'r2', name: 'Fim do dia', enabled: false })]);
    expect(await ensureSystemRoutines(again)).toEqual([]);
    expect(again.saveEdjiRoutine).not.toHaveBeenCalled();
  });

  it('replaces the old Bom dia moment', async () => {
    const backend = backendWith([stored({ id: 'old', name: MORNING_BRIEF_NAME })]);
    await ensureSystemRoutines(backend);
    expect(backend.deleteRoutine).toHaveBeenCalledWith('old');
  });

  it('does not count a routine of the person with the same name', async () => {
    const backend = backendWith([stored({ createdBy: 'agent' }), stored({ id: 'mine', name: MORNING_BRIEF_NAME, createdBy: 'agent' })]);
    expect(await ensureSystemRoutines(backend)).toHaveLength(2);
    expect(backend.deleteRoutine).not.toHaveBeenCalled();
  });
});

describe('routines.test output with conditions (ADR 0019)', () => {
  it('says which conditions a test could not evaluate', () => {
    const line = describeTestCase({ label: 'exemplo 1', outcome: 'run', values: {}, actions: [{ kind: 'open_app' }], unchecked: ['manha'] });
    expect(line).toBe('exemplo 1: passou · open_app · condições não avaliadas no teste: manha');
  });
});
