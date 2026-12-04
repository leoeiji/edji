import { parseRoutineDraft } from '../schema';
import { MORNING_BRIEF, ensureMorningBrief, type MomentsBackend } from '../moments';
import { describeTestCase } from '../tools';
import type { Routine } from '../types';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));

const stored = (r: Partial<Routine>): Routine => ({
  ...MORNING_BRIEF,
  id: 'r1',
  enabled: true,
  createdBy: 'edji',
  createdAt: 0,
  updatedAt: 0,
  lastRunAt: null,
  ...r,
});

describe('the morning brief', () => {
  it('is a valid routine that answers in the Edji conversation on weekdays at 7h', () => {
    const parsed = parseRoutineDraft(MORNING_BRIEF, { placeIds: [], tools: [] });
    expect(parsed.ok).toBe(true);
    expect(MORNING_BRIEF.trigger).toEqual({ kind: 'time', at: '07:00', days: [1, 2, 3, 4, 5] });
    expect(MORNING_BRIEF.actions[0]).toEqual(expect.objectContaining({ kind: 'ask_agent', reply: 'conversation' }));
  });

  it('is created once, as a moment of the Edji', async () => {
    const backend: MomentsBackend = { listRoutines: jest.fn(async () => []), saveEdjiRoutine: jest.fn(async () => stored({})) };
    await ensureMorningBrief(backend);
    expect(backend.saveEdjiRoutine).toHaveBeenCalledWith(MORNING_BRIEF);

    const again: MomentsBackend = { listRoutines: jest.fn(async () => [stored({})]), saveEdjiRoutine: jest.fn() };
    expect(await ensureMorningBrief(again)).toBeNull();
    expect(again.saveEdjiRoutine).not.toHaveBeenCalled();
  });

  it('does not count a routine of the person with the same name', async () => {
    const backend: MomentsBackend = {
      listRoutines: jest.fn(async () => [stored({ createdBy: 'agent' })]),
      saveEdjiRoutine: jest.fn(async () => stored({})),
    };
    await ensureMorningBrief(backend);
    expect(backend.saveEdjiRoutine).toHaveBeenCalled();
  });
});

describe('routines.test output with conditions (ADR 0019)', () => {
  it('says which conditions a test could not evaluate', () => {
    const line = describeTestCase({ label: 'exemplo 1', outcome: 'run', values: {}, actions: [{ kind: 'open_app' }], unchecked: ['manha'] });
    expect(line).toBe('exemplo 1: passou · open_app · condições não avaliadas no teste: manha');
  });
});
