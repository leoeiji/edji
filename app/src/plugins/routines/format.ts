import type { RoutineRun } from './types';

export function runLabel(run: Pick<RoutineRun, 'outcome' | 'detail'>): string {
  if (run.outcome === 'done') return run.detail || 'Feito';
  return run.detail || (run.outcome === 'blocked' ? 'Bloqueada' : 'Falhou');
}
