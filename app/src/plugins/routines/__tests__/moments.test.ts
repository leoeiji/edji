import { parseRoutineDraft } from '../schema';
import { MORNING_BRIEF_NAME, SYSTEM_ROUTINES, SYSTEM_ROUTINE_NAMES, ensureSystemRoutines, outdated, type MomentsBackend } from '../moments';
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
  updateRoutine: jest.fn(async (id, draft) => stored({ ...draft, id })),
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

  it('updates a system routine whose request changed, and leaves an equal one alone', async () => {
    const mine: Routine['trigger'] = { kind: 'time', at: '07:30', days: [1, 2, 3, 4, 5] };
    const old = stored({ id: 'm', name: 'Resumo da manhã', trigger: mine, actions: [{ kind: 'ask_agent', prompt: 'prompt antigo', reply: 'feed' }] });
    const backend = backendWith([old, stored({ id: 'f', ...SYSTEM_ROUTINES[1] })]);
    await ensureSystemRoutines(backend);
    expect(backend.updateRoutine).toHaveBeenCalledTimes(1);
    expect(backend.updateRoutine).toHaveBeenCalledWith('m', { ...SYSTEM_ROUTINES[0], trigger: mine });
  });

  it('does not count key order, extra stored fields or the time as a change', () => {
    const r = SYSTEM_ROUTINES[0];
    const a = r.actions[0] as { kind: 'ask_agent'; prompt: string; reply?: string };
    const copy = { actions: [{ reply: a.reply, prompt: a.prompt, kind: a.kind, extra: 1 } as typeof a] };
    expect(outdated(copy as never, r)).toBe(false);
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
