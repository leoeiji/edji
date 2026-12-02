import type { Memory } from './types';
import { dayOf } from './types';

/** Facts read into each turn, at most: the newest, so a change always makes it in. */
export const MAX_PROFILE_FACTS = 60;
/** Length of the fact lines, at most; older facts beyond it stay reachable by search. */
export const MAX_PROFILE_CHARS = 3000;

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

/** "sábado, 29/11/2026", without Intl (Hermes may ship without the locale). */
export function todayLine(now: number): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} (${dayOf(now)})`;
}

/**
 * The block added to the instructions of a chat or voice turn (ADR 0012):
 * the facts from the newest back
 * while they fit, written oldest first so the newer of two that disagree
 * comes last and wins. [facts] come newest first; [total] counts all of them.
 * Empty when there is no fact: the date comes from the core's "agora" line.
 */
export function profileText(facts: Memory[], total: number): string {
  const lines: string[] = [];
  let size = 0;
  for (const f of facts.slice(0, MAX_PROFILE_FACTS)) {
    const line = `- ${dayOf(f.createdAt)} ${f.text}`;
    if (size + line.length > MAX_PROFILE_CHARS) break;
    lines.push(line);
    size += line.length + 1;
  }
  if (!lines.length) return '';
  const out = ['## Memória'];
  {
    out.push(
      'Fatos sobre a pessoa, anotados em conversas anteriores, do mais antigo ao mais novo. Se dois se contradizem, vale o mais novo. Use quando ajudar, sem anunciar que lembrou.',
      ...lines.reverse(),
    );
    const left = total - lines.length;
    if (left > 0) out.push(`(Há mais ${left} ${left === 1 ? 'fato antigo' : 'fatos antigos'}: memory__search encontra.)`);
  }
  return out.join('\n');
}
