import type { EdjiAssistant } from '../../../modules/edji-assistant';
import type { Routine, RoutineDraft } from './types';

/** What creating the Edji's moments needs from the device; the native module in the app, a fake in tests. */
export type MomentsBackend = Pick<NonNullable<typeof EdjiAssistant>, 'listRoutines' | 'saveEdjiRoutine'>;

export const MORNING_BRIEF_NAME = 'Bom dia';

/**
 * The morning brief (ADR 0019): the first of the Edji's moments, a routine of
 * the Edji's own. At 7h on weekdays, a proactive turn with reading tools only
 * writes it to the Edji's conversation, with a notification. A chosen time,
 * so the quiet hours don't hold it back; the daily limit does.
 */
export const MORNING_BRIEF: RoutineDraft = {
  name: MORNING_BRIEF_NAME,
  trigger: { kind: 'time', at: '07:00', days: [1, 2, 3, 4, 5] },
  steps: [],
  actions: [
    {
      kind: 'ask_agent',
      prompt:
        'Prepare o bom dia de hoje: os compromissos da agenda, o que a memória diz que importa hoje e, se fizer sentido, ' +
        'como estão os gastos do mês. No máximo cinco linhas, começando pelo primeiro compromisso.',
      reply: 'conversation',
    },
  ],
  examples: [],
};

/**
 * Creates the morning brief unless a moment with its name exists. Called when
 * the person turns on "O Edji pode falar sozinho", never before (ADR 0019).
 * Returns the routine, or null when it was already there.
 */
export async function ensureMorningBrief(backend: MomentsBackend): Promise<Routine | null> {
  const existing = await backend.listRoutines();
  if (existing.some((r) => r.createdBy === 'edji' && r.name === MORNING_BRIEF_NAME)) return null;
  return backend.saveEdjiRoutine(MORNING_BRIEF);
}
