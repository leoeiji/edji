import { Appearance } from 'react-native';
import { applyThemeChoice, parseThemeChoice } from '../appearance';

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
