import type { Plugin } from '@/core/plugin';
import { destinationsFor } from '../destinations';
import {
  activeShortcut,
  barShortcuts,
  DEFAULT_SHORTCUTS,
  groupTarget,
  moveShortcut,
  parseShortcuts,
  shortcutOptions,
  toggleShortcut,
} from '../shortcuts';

const plugin = (id: string, title: string, group?: 'agent' | 'health') =>
  ({ id, name: id, version: 1, view: { title, group, Component: () => null } }) as unknown as Plugin;

/** The app today: every plugin with a screen turned on. */
const ALL = destinationsFor([
  plugin('routines', 'Rotinas'),
  plugin('finance', 'Finanças'),
  plugin('usage', 'Uso', 'agent'),
  plugin('memory', 'Memória', 'agent'),
  plugin('tone', 'Tom', 'agent'),
  plugin('nutrition', 'Nutrição', 'health'),
]);
const OPTIONS = shortcutOptions(ALL);

describe('shortcutOptions', () => {
  it('offers groups with more than one screen, then every screen but the chat and the fixed ones', () => {
    expect(OPTIONS.map((o) => o.key)).toEqual(['group:agent', 'skills', 'mcp', 'commands', 'usage', 'memory', 'tone', 'nutrition', 'routines', 'finance']);
  });

  it('leaves out Saúde while it has only Nutrição, since the two would open the same screen', () => {
    expect(OPTIONS.some((o) => o.key === 'group:health')).toBe(false);
    const twoHealth = destinationsFor([plugin('nutrition', 'Nutrição', 'health'), plugin('sleep', 'Sono', 'health')]);
    expect(shortcutOptions(twoHealth)[1]).toEqual({ key: 'group:health', title: 'Saúde', group: 'health' });
  });
});

describe('barShortcuts', () => {
  it('starts with Nutrição, Finanças, Rotinas and Memória', () => {
    expect(barShortcuts(DEFAULT_SHORTCUTS, OPTIONS).map((s) => s.title)).toEqual(['Nutrição', 'Finanças', 'Rotinas', 'Memória']);
  });

  it('drops a turned-off plugin without a gap and brings it back when it is on again', () => {
    const withoutFinance = shortcutOptions(ALL.filter((d) => d.key !== 'finance'));
    expect(barShortcuts(DEFAULT_SHORTCUTS, withoutFinance).map((s) => s.key)).toEqual(['nutrition', 'routines', 'memory']);
    expect(barShortcuts(DEFAULT_SHORTCUTS, OPTIONS).map((s) => s.key)).toEqual(DEFAULT_SHORTCUTS);
  });

  it('never shows more than four', () => {
    expect(barShortcuts(['usage', 'tone', 'skills', 'mcp', 'routines'], OPTIONS)).toHaveLength(4);
  });
});

describe('activeShortcut', () => {
  const bar = barShortcuts(['group:agent', 'nutrition', 'routines'], OPTIONS);

  it('lights Conversa on the chat and a pinned screen on itself', () => {
    expect(activeShortcut(bar, 'home', ALL)).toBe('home');
    expect(activeShortcut(bar, 'routines', ALL)).toBe('routines');
  });

  it('lights the group on any of its screens', () => {
    expect(activeShortcut(bar, 'tone', ALL)).toBe('group:agent');
    expect(activeShortcut(bar, 'skills', ALL)).toBe('group:agent');
  });

  it('prefers a pinned screen over its group', () => {
    const both = barShortcuts(['group:agent', 'memory'], OPTIONS);
    expect(activeShortcut(both, 'memory', ALL)).toBe('memory');
  });

  it('lights nothing on a screen reached only from the side panel', () => {
    expect(activeShortcut(bar, 'settings', ALL)).toBeNull();
    expect(activeShortcut(bar, 'finance', ALL)).toBeNull();
  });
});

describe('groupTarget', () => {
  it('opens the last screen used in the group, else the first', () => {
    expect(groupTarget(ALL, 'agent', 'tone')).toBe('tone');
    expect(groupTarget(ALL, 'agent', null)).toBe('skills');
  });

  it('falls back to the first when the last one was turned off', () => {
    expect(groupTarget(ALL.filter((d) => d.key !== 'tone'), 'agent', 'tone')).toBe('skills');
  });
});

describe('toggleShortcut', () => {
  it('appends while there is room and removes what is there', () => {
    expect(toggleShortcut(['routines'], 'usage', OPTIONS)).toEqual(['routines', 'usage']);
    expect(toggleShortcut(['routines', 'usage'], 'routines', OPTIONS)).toEqual(['usage']);
  });

  it('refuses a fifth and ignores what is not offered', () => {
    expect(toggleShortcut(DEFAULT_SHORTCUTS, 'usage', OPTIONS)).toEqual(DEFAULT_SHORTCUTS);
    expect(toggleShortcut(['routines'], 'settings', OPTIONS)).toEqual(['routines']);
    expect(toggleShortcut(['routines'], 'home', OPTIONS)).toEqual(['routines']);
  });

  it('frees the place of a turned-off plugin when the person picks again', () => {
    const withoutFinance = shortcutOptions(ALL.filter((d) => d.key !== 'finance'));
    expect(toggleShortcut(DEFAULT_SHORTCUTS, 'usage', withoutFinance)).toEqual(['nutrition', 'routines', 'memory', 'usage']);
  });
});

describe('moveShortcut', () => {
  it('moves an item up and down', () => {
    expect(moveShortcut(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveShortcut(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveShortcut(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
});

describe('parseShortcuts', () => {
  it('reads the saved list and falls back to the default on anything else', () => {
    expect(parseShortcuts('["routines","group:agent"]')).toEqual(['routines', 'group:agent']);
    expect(parseShortcuts('[]')).toEqual([]);
    expect(parseShortcuts(null)).toEqual(DEFAULT_SHORTCUTS);
    expect(parseShortcuts('{')).toEqual(DEFAULT_SHORTCUTS);
    expect(parseShortcuts('[1]')).toEqual(DEFAULT_SHORTCUTS);
  });
});
