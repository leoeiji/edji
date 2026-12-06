import { HOME } from './destinations';

/**
 * Screens to go back to, oldest first, without the current one. Conversa is
 * the root: it is never in the list, and showing it empties the list, so back
 * on Conversa leaves the app.
 */
export type History = string[];

/**
 * The list after going from [from] to [to]. Going to a screen already in the
 * list goes back to it (drops what came after), so tapping around the bar
 * never grows the list past the screens there are.
 */
export function pushHistory(history: History, from: string, to: string): History {
  if (to === from) return history;
  if (to === HOME.key) return [];
  const next = from === HOME.key ? [...history] : [...history, from];
  const at = next.indexOf(to);
  return at >= 0 ? next.slice(0, at) : next;
}

/**
 * Where back goes from [current]: the newest screen in the list that still
 * exists (a plugin turned off is skipped), else Conversa; `null` on Conversa,
 * where back leaves the app.
 */
export function popHistory(history: History, current: string, exists: (key: string) => boolean): { to: string; history: History } | null {
  if (current === HOME.key) return null;
  const rest = [...history];
  while (rest.length > 0) {
    const to = rest.pop()!;
    if (to !== current && exists(to)) return { to, history: rest };
  }
  return { to: HOME.key, history: [] };
}
