import { addDays, dayKey, dayRange, daysBetween, longDay, nowLine, parseDayKey, shortDay, utcOffset, weekdayOf } from '../dates';

// Tests run in America/Sao_Paulo (src/testing/timeZone.js): no daylight saving since 2019.
const AT = new Date(2026, 11, 1, 14, 32).getTime(); // terça, 01/12/2026 14:32

describe('dates', () => {
  it('reads the local day, never the UTC one', () => {
    expect(dayKey(new Date(2026, 11, 1, 23, 59).getTime())).toBe('2026-12-01'); // 02:59 UTC of the 2nd
    expect(dayKey(new Date(2026, 11, 2, 0, 0).getTime())).toBe('2026-12-02');
    expect(utcOffset(AT)).toBe('-03:00');
  });

  it('refuses days that do not exist and knows leap years', () => {
    expect(parseDayKey('2026-02-29')).toBeNull();
    expect(parseDayKey('2028-02-29')).toEqual([2028, 2, 29]);
    expect(parseDayKey('2026-13-01')).toBeNull();
    expect(parseDayKey('1/12/2026')).toBeNull();
  });

  it('moves across month and year ends', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-11-25', '2026-12-01')).toBe(6);
    expect(daysBetween('2026-12-01', '2026-11-25')).toBe(-6);
  });

  it('gives the bounds of a local day', () => {
    const [from, to] = dayRange('2026-12-01')!;
    expect(from).toBe(new Date(2026, 11, 1).getTime());
    expect(to - from).toBe(86_400_000);
  });

  it('names days in Portuguese without Intl', () => {
    expect(weekdayOf('2026-12-01')).toBe(2);
    expect(longDay('2026-12-01')).toBe('terça-feira, 01/12/2026');
    expect(shortDay('2026-12-01')).toBe('Terça, 1 de dez');
    expect(shortDay('2026-11-29')).toBe('Domingo, 29 de nov');
  });

  it('writes the "agora" line with weekday, date, time and offset', () => {
    expect(nowLine(AT)).toContain('Agora: terça-feira, 01/12/2026, 14:32 (UTC-03:00, 2026-12-01).');
  });
});
