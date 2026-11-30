import { dayOf, fold, parseDay, parseMemoryInput } from '../types';

describe('memory input', () => {
  it('dates an event without a day with today', () => {
    expect(parseMemoryInput({ kind: 'event', text: 'Foi ao dentista' }, '2026-11-29')).toEqual({
      ok: true,
      value: { kind: 'event', text: 'Foi ao dentista', occurredOn: '2026-11-29', people: [], place: null },
    });
  });

  it('keeps people and place on events, never on facts', () => {
    const e = parseMemoryInput({ kind: 'event', text: 'Jantar', date: '2026-11-22', people: ['Marina', ' Marina ', 'Caio'], place: 'Centro' }, '2026-11-29');
    expect(e.ok && e.value).toMatchObject({ occurredOn: '2026-11-22', people: ['Marina', 'Caio'], place: 'Centro' });
    const f = parseMemoryInput({ kind: 'fact', text: '  Mora   em Curitiba ', people: ['X'], date: '2026-01-01' }, '2026-11-29');
    expect(f).toEqual({ ok: true, value: { kind: 'fact', text: 'Mora em Curitiba', occurredOn: null, people: [], place: null } });
  });

  it('rejects a bad kind, an empty or long text and a bad date', () => {
    expect(parseMemoryInput({ kind: 'nota', text: 'x' }, '2026-11-29').ok).toBe(false);
    expect(parseMemoryInput({ kind: 'fact', text: '  ' }, '2026-11-29').ok).toBe(false);
    expect(parseMemoryInput({ kind: 'fact', text: 'a'.repeat(301) }, '2026-11-29').ok).toBe(false);
    expect(parseMemoryInput({ kind: 'event', text: 'x', date: 'ontem' }, '2026-11-29').ok).toBe(false);
  });

  it('accepts only real calendar days', () => {
    expect(parseDay('2026-02-28')).toBe('2026-02-28');
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('29/11/2026')).toBeNull();
  });

  it('formats local days and folds accents', () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05');
    expect(fold(' São PAULO ')).toBe('sao paulo');
  });
});
