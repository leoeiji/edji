/** The days of a month in rows of exactly seven, Sunday first; null before the first day and after the last. */
export function monthWeeks<D>(days: D[], firstWeekday: number): (D | null)[][] {
  const cells: (D | null)[] = [...Array<null>(firstWeekday).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
