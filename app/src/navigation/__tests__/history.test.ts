import { HOME } from '../destinations';
import { popHistory, pushHistory, type History } from '../history';

const home = HOME.key;
const all = () => true;

/** Walks [keys] from Conversa and returns the history. */
const walk = (...keys: string[]) => {
  let h: History = [];
  let at = home;
  for (const k of keys) {
    h = pushHistory(h, at, k);
    at = k;
  }
  return { h, at };
};

describe('pushHistory', () => {
  it('keeps the screens to go back to, without Conversa or the current one', () => {
    expect(walk('nutrition', 'finance', 'settings').h).toEqual(['nutrition', 'finance']);
  });

  it('ignores showing the same screen again', () => {
    expect(walk('nutrition', 'nutrition').h).toEqual([]);
  });

  it('empties on Conversa, the root', () => {
    expect(walk('nutrition', 'finance', home).h).toEqual([]);
  });

  it('goes back to a screen already in the list instead of growing it', () => {
    expect(walk('nutrition', 'finance', 'routines', 'finance').h).toEqual(['nutrition']);
    expect(walk('nutrition', 'finance', 'nutrition', 'finance', 'nutrition').h).toEqual([]);
  });
});

describe('popHistory', () => {
  it('goes to the previous screen', () => {
    const { h, at } = walk('nutrition', 'finance');
    expect(popHistory(h, at, all)).toEqual({ to: 'nutrition', history: [] });
  });

  it('goes to Conversa when nothing is left, then lets the app close', () => {
    expect(popHistory([], 'settings', all)).toEqual({ to: home, history: [] });
    expect(popHistory([], home, all)).toBeNull();
  });

  it('skips screens that are gone (a plugin turned off)', () => {
    const { h, at } = walk('nutrition', 'finance', 'settings');
    expect(popHistory(h, at, (k) => k !== 'finance')).toEqual({ to: 'nutrition', history: [] });
  });

  it('walks back to Conversa one screen at a time', () => {
    let { h, at } = walk('nutrition', 'finance', 'settings');
    const seen: string[] = [];
    for (let r = popHistory(h, at, all); r; r = popHistory(h, at, all)) {
      ({ to: at, history: h } = r);
      seen.push(at);
    }
    expect(seen).toEqual(['finance', 'nutrition', home]);
  });
});
