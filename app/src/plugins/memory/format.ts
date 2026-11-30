import { dayOf, type Memory } from './types';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "14 out 2026" from `YYYY-MM-DD`, without Intl. */
export function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** The day shown for a memory: when it happened (event) or when it was noted (fact). */
export function memoryDay(m: Pick<Memory, 'kind' | 'occurredOn' | 'createdAt'>): string {
  return shortDay(m.kind === 'event' && m.occurredOn ? m.occurredOn : dayOf(m.createdAt));
}

export function sourceLabel(m: Pick<Memory, 'source'>): string {
  return m.source === 'user' ? 'você pediu' : 'aprendido na conversa';
}

/** "14 out 2026, 19:42". */
export function notedAt(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shortDay(dayOf(ms))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
