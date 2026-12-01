import { permissionById, type PermissionId } from '@/core/permissions';
import { formatWhen } from '@/core/when';
import type { Routine, RoutineRun } from './types';

/** The line under a routine in the list: a missing permission wins over open failures, which win over the last run. */
export function routineFooter(
  routine: Pick<Routine, 'lastRunAt'>,
  missing: PermissionId[],
  openFailures = 0,
  now: number = Date.now(),
): string {
  if (missing.length > 0) return `Falta ${lowerFirst(permissionById(missing[0]).label)}`;
  if (openFailures > 0) return openFailures === 1 ? '1 falha para corrigir' : `${openFailures} falhas para corrigir`;
  if (routine.lastRunAt) return `Última vez ${lowerFirst(formatWhen(routine.lastRunAt, now))}`;
  return 'Nunca rodou';
}

export function runLabel(run: Pick<RoutineRun, 'outcome' | 'detail'>): string {
  if (run.outcome === 'done') return run.detail || 'Feito';
  return run.detail || (run.outcome === 'blocked' ? 'Bloqueada' : 'Falhou');
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
