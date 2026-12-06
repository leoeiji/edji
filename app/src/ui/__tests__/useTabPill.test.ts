import { pillMove } from '../useTabPill';

describe('pillMove', () => {
  it('slides from one lit item to another', () => {
    expect(pillMove(true, false, true)).toBe('slide');
  });

  it('appears in place the first time instead of sliding in from the corner', () => {
    expect(pillMove(false, false, true)).toBe('appear');
  });

  it('only jumps when the person asked for reduced motion', () => {
    expect(pillMove(true, true, true)).toBe('jump');
    expect(pillMove(false, true, true)).toBe('jump');
  });

  it('hides when no item is lit', () => {
    expect(pillMove(true, false, false)).toBe('hide');
    expect(pillMove(true, true, false)).toBe('hide');
  });
});
