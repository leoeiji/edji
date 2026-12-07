import { themes } from '../colors';
import { getThemeName, setThemeName } from '../variant';

describe('theme name', () => {
  afterEach(() => setThemeName('edji'));

  it('starts with the Edji theme and switches', () => {
    expect(getThemeName()).toBe('edji');
    setThemeName('christmas');
    expect(getThemeName()).toBe('christmas');
  });

  it('gives every theme the same roles in light and dark', () => {
    const roles = Object.keys(themes.edji.light).sort();
    for (const t of Object.values(themes)) {
      expect(Object.keys(t.light).sort()).toEqual(roles);
      expect(Object.keys(t.dark).sort()).toEqual(roles);
    }
  });
});
