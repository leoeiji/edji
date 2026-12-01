import { artTarget, playsArt, SPLASH_EDJI } from '../splash';

describe('artTarget', () => {
  it.each([
    [360, 640],
    [412, 915],
    [800, 1280],
  ])('fills the width and bleeds off the bottom on %ix%i, leaving room for the name', (width, height) => {
    const { scale, y } = artTarget(width, height);
    const size = SPLASH_EDJI * scale;
    const top = height / 2 + y - size / 2;
    expect(size).toBeGreaterThan(width);
    expect(top + size).toBeGreaterThan(height);
    expect(top).toBeGreaterThan(80);
  });
});

it('plays only on a plain start with motion on', () => {
  expect(playsArt(null, false)).toBe(true);
  expect(playsArt('edji://settings', false)).toBe(false);
  expect(playsArt(null, true)).toBe(false);
});
