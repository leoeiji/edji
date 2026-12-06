import { AGENT_GROUP_TITLE, HEALTH_GROUP_TITLE, HOME, isFixed, type Destination } from './destinations';

/** A side-panel group that can sit on the bar as one item (ADR 0023). */
export type GroupId = NonNullable<Destination['group']>;

/** What a bar item opens: a screen (a destination key) or a whole group (`group:<id>`). */
export type ShortcutKey = string;

/** Up to this many items after Conversa, which is always first. */
export const MAX_SHORTCUTS = 4;

/** The bar on a new install: Nutrição, Finanças, Rotinas, Memória. */
export const DEFAULT_SHORTCUTS: ShortcutKey[] = ['nutrition', 'finance', 'routines', 'memory'];

export const GROUP_TITLES: Record<GroupId, string> = { agent: AGENT_GROUP_TITLE, health: HEALTH_GROUP_TITLE };

/** One thing the "Atalhos" sheet offers, and what a bar item shows. */
export type Shortcut = { key: ShortcutKey; title: string; group?: GroupId };

export const groupKey = (group: GroupId): ShortcutKey => `group:${group}`;

export function groupOf(key: ShortcutKey): GroupId | null {
  const m = key.match(/^group:(agent|health)$/);
  return m ? (m[1] as GroupId) : null;
}

/** The screens of a group, in side-panel order. */
export function groupScreens(destinations: Destination[], group: GroupId): Destination[] {
  return destinations.filter((d) => d.group === group);
}

/**
 * What can go on the bar: each group with more than one screen (a group of one
 * is the same as its screen), then every screen but Conversa, which is always
 * there, and the fixed ones (Configurações, Permissões, Registro), which stay
 * in the side panel only. A disabled plugin has no destination, so it is not
 * offered.
 */
export function shortcutOptions(destinations: Destination[]): Shortcut[] {
  const groups = (Object.keys(GROUP_TITLES) as GroupId[])
    .filter((g) => groupScreens(destinations, g).length > 1)
    .map((g): Shortcut => ({ key: groupKey(g), title: GROUP_TITLES[g], group: g }));
  const screens = destinations.filter((d) => d.key !== HOME.key && !isFixed(d)).map((d): Shortcut => ({ key: d.key, title: d.title }));
  return [...groups, ...screens];
}

/**
 * The bar after Conversa: the saved choice, in its order, without what is no
 * longer offered (a plugin turned off leaves no gap; it comes back when turned
 * on again, because the saved list keeps it).
 */
export function barShortcuts(saved: ShortcutKey[], options: Shortcut[]): Shortcut[] {
  const byKey = new Map(options.map((o) => [o.key, o]));
  return saved.flatMap((k) => byKey.get(k) ?? []).slice(0, MAX_SHORTCUTS);
}

/**
 * The bar item lit for the current screen: Conversa on the chat, the screen
 * itself when it is pinned, else its group when the group is pinned, else none
 * (a screen reached from the side panel only).
 */
export function activeShortcut(bar: Shortcut[], current: string, destinations: Destination[]): ShortcutKey | null {
  if (current === HOME.key) return HOME.key;
  if (bar.some((s) => s.key === current)) return current;
  const group = destinations.find((d) => d.key === current)?.group;
  if (group && bar.some((s) => s.key === groupKey(group))) return groupKey(group);
  return null;
}

/** The screen a group item opens: the last one used, while it is still there, else the group's first. */
export function groupTarget(destinations: Destination[], group: GroupId, last: string | null): string | null {
  const screens = groupScreens(destinations, group);
  return (screens.find((d) => d.key === last) ?? screens[0])?.key ?? null;
}

/** Turns a shortcut on (at the end, while there is room) or off. Conversa and unknown keys are ignored. */
export function toggleShortcut(saved: ShortcutKey[], key: ShortcutKey, options: Shortcut[]): ShortcutKey[] {
  if (!options.some((o) => o.key === key)) return saved;
  const visible = barShortcuts(saved, options).map((s) => s.key);
  if (visible.includes(key)) return visible.filter((k) => k !== key);
  return visible.length < MAX_SHORTCUTS ? [...visible, key] : visible;
}

/** Moves the item at [from] to [to] (indexes of the bar after Conversa). */
export function moveShortcut(keys: ShortcutKey[], from: number, to: number): ShortcutKey[] {
  if (from === to || from < 0 || from >= keys.length) return keys;
  const next = [...keys];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Reads the saved list; anything that is not a list of strings means the default. */
export function parseShortcuts(raw: string | null): ShortcutKey[] {
  if (raw === null) return DEFAULT_SHORTCUTS;
  try {
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value;
  } catch {
    // Falls through to the default.
  }
  return DEFAULT_SHORTCUTS;
}
