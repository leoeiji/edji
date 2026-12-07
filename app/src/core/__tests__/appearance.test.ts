import { Appearance } from 'react-native';
import { applyThemeChoice, launcherIconFor, parseIconChoice, parseThemeChoice, parseThemeName } from '../appearance';

describe('theme choice', () => {
  it('falls back to the system for missing or unknown values', () => {
    expect(parseThemeChoice(null)).toBe('system');
    expect(parseThemeChoice('sepia')).toBe('system');
    expect(parseThemeChoice('dark')).toBe('dark');
  });

  it('overrides the color scheme, and gives it back to the system', () => {
    const set = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    applyThemeChoice('light');
    applyThemeChoice('system');
    expect(set.mock.calls).toEqual([['light'], ['unspecified']]);
    set.mockRestore();
  });
});

describe('theme name (ADR 0033)', () => {
  it('falls back to the Edji theme for missing or unknown values', () => {
    expect(parseThemeName(null)).toBe('edji');
    expect(parseThemeName('easter')).toBe('edji');
    expect(parseThemeName('christmas')).toBe('christmas');
  });

  it('has the icon follow the theme unless the person turns it off', () => {
    expect(parseIconChoice(null)).toBe(true);
    expect(parseIconChoice('0')).toBe(false);
    expect(launcherIconFor('christmas', true)).toBe('christmas');
    expect(launcherIconFor('christmas', false)).toBe('default');
    expect(launcherIconFor('edji', true)).toBe('default');
  });
});
