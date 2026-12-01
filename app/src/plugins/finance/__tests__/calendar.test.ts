import { monthWeeks } from '../calendar';

const days = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('monthWeeks', () => {
  it('puts each day under its weekday, in rows of seven', () => {
    // November 2026 starts on a Sunday, December on a Tuesday.
    expect(monthWeeks(days(30), 0)[1]).toEqual([8, 9, 10, 11, 12, 13, 14]);
    const december = monthWeeks(days(31), 2);
    expect(december[0]).toEqual([null, null, 1, 2, 3, 4, 5]);
    expect(december.every((w) => w.length === 7)).toBe(true);
  });

  it('keeps every day once, in order', () => {
    for (let first = 0; first < 7; first++) expect(monthWeeks(days(31), first).flat().filter(Boolean)).toEqual(days(31));
  });
});
