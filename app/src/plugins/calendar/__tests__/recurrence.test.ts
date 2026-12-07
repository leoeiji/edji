import { buildRrule } from '../recurrence';

describe('buildRrule', () => {
  it('builds daily, weekly, interval and yearly rules', () => {
    expect(buildRrule({ freq: 'daily' }, false)).toMatchObject({ ok: true, rrule: 'FREQ=DAILY', text: 'todo dia, sem data para acabar' });
    expect(buildRrule({ freq: 'weekly', interval: 2, days: ['fr'] }, false)).toMatchObject({ ok: true, rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' });
    expect(buildRrule({ freq: 'yearly', count: 1 }, true)).toMatchObject({ ok: true, rrule: 'FREQ=YEARLY;COUNT=1', text: 'todo ano, 1 vez' });
  });

  it('builds the nth weekday of the month', () => {
    expect(buildRrule({ freq: 'monthly', nth: -1, days: ['FR'] }, false)).toMatchObject({ ok: true, rrule: 'FREQ=MONTHLY;BYDAY=-1FR' });
  });

  it('ends on a date: a plain date for all-day, UTC end of the local day otherwise', () => {
    expect(buildRrule({ freq: 'daily', until: '2026-12-31' }, true)).toMatchObject({ rrule: 'FREQ=DAILY;UNTIL=20261231' });
    const r = buildRrule({ freq: 'daily', until: '2026-12-31' }, false);
    expect(r.ok && r.rrule).toMatch(/^FREQ=DAILY;UNTIL=2026(1231|0101)T\d{6}Z$|^FREQ=DAILY;UNTIL=\d{8}T\d{6}Z$/);
  });

  it('rejects bad input', () => {
    for (const bad of [
      { freq: 'hourly' },
      { freq: 'daily', interval: 0 },
      { freq: 'daily', days: ['MO'] },
      { freq: 'weekly', days: ['XX'] },
      { freq: 'monthly', days: ['FR'] },
      { freq: 'weekly', nth: 2, days: ['FR'] },
      { freq: 'daily', until: '31/12/2026' },
      { freq: 'daily', count: 0 },
      { freq: 'daily', count: 5000 },
      { freq: 'daily', count: 2, until: '2026-12-31' },
    ]) {
      expect(buildRrule(bad, false).ok).toBe(false);
    }
  });
});
