import type { EdjiAssistant } from '../../../modules/edji-assistant';
import type { Routine, RoutineDraft } from './types';

/** What creating the system routines needs from the device; the native module in the app, a fake in tests. */
export type MomentsBackend = Pick<NonNullable<typeof EdjiAssistant>, 'listRoutines' | 'saveEdjiRoutine' | 'deleteRoutine' | 'updateRoutine'>;

/** The first moment (ADR 0019), replaced by "Resumo da manhã" (ADR 0030); removed where it was created. */
export const MORNING_BRIEF_NAME = 'Bom dia';

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * Routines the app ships (ADR 0030): created by the Edji (`createdBy: 'edji'`),
 * proactive turns with reading tools, the public sources of the Feed and
 * `feed.publish`. The person can only turn one on or off; the agent can't
 * change or delete them. Chosen times, so the quiet hours don't hold them
 * back; the daily limit does. Without the Feed plugin, the answer goes to the
 * Edji's conversation instead.
 */
export const SYSTEM_ROUTINES: RoutineDraft[] = [
  {
    name: 'Resumo da manhã',
    trigger: { kind: 'time', at: '08:00', days: [...EVERY_DAY] },
    steps: [],
    actions: [
      {
        kind: 'ask_agent',
        prompt:
          'Resumo da manhã: clima de hoje na cidade da pessoa (feed.weather; cidade da memória ou do contexto, sem ela pule), a agenda de hoje ' +
          'e três assuntos que importam para ela, pelos interesses da memória. Pesquise cada assunto (research.deep quick, ou feed.news sem ele) ' +
          'e explique em um parágrafo com fontes; o que mais pesa no dia ganha um standard e uma seção Entenda, com diagram se ajudar. ' +
          'Título pelo que mais pesa; clima nos números do topo.',
        reply: 'feed',
      },
    ],
    examples: [],
  },
  {
    name: 'Fim do dia',
    trigger: { kind: 'time', at: '21:00', days: [...EVERY_DAY] },
    steps: [],
    actions: [
      {
        kind: 'ask_agent',
        prompt:
          'Feche o dia: o que aconteceu na agenda hoje, os gastos de hoje comparados com a média do mês (se houver), ' +
          'o primeiro compromisso de amanhã e o clima de amanhã cedo (feed.weather). Curto; sem novidade relevante, diga isso em uma frase.',
        reply: 'feed',
      },
    ],
    examples: [],
  },
];

export const SYSTEM_ROUTINE_NAMES = SYSTEM_ROUTINES.map((r) => r.name);

/**
 * Creates the system routines that are missing (by name) and removes the old
 * "Bom dia". Called when the person turns on "O Edji pode falar sozinho" and
 * when the Feed is turned on with it allowed, never before (ADR 0019).
 * Returns the routines it created.
 */
export async function ensureSystemRoutines(backend: MomentsBackend): Promise<Routine[]> {
  const existing = (await backend.listRoutines()).filter((r) => r.createdBy === 'edji');
  for (const old of existing.filter((r) => r.name === MORNING_BRIEF_NAME)) await backend.deleteRoutine(old.id);
  const created: Routine[] = [];
  for (const draft of SYSTEM_ROUTINES) {
    const current = existing.find((r) => r.name === draft.name);
    if (!current) {
      created.push(await backend.saveEdjiRoutine(draft));
      continue;
    }
    // A new version of the app may ship a better request (ADR 0031): replace the request, keeping the time and the switch as the person left them.
    if (outdated(current, draft)) await backend.updateRoutine(current.id, { ...draft, trigger: current.trigger });
  }
  return created;
}

/**
 * Whether a stored system routine asks something else than this version of
 * the app ships (ADR 0031). Only each request and its reply count, so a time
 * the person changed or a copy the native side normalized is not a change.
 */
export function outdated(current: Pick<Routine, 'actions'>, draft: Pick<RoutineDraft, 'actions'>): boolean {
  const shape = (r: Pick<RoutineDraft, 'actions'>) =>
    JSON.stringify(r.actions.map((a) => (a.kind === 'ask_agent' ? [a.kind, a.prompt, a.reply ?? null] : [a.kind])));
  return shape(current) !== shape(draft);
}
