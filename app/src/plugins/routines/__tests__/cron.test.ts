import { cronTool } from '../tools';
import { describeCron, firstTime, nextRuns, parseCron } from '../cron';
import { parseRoutineDraft } from '../schema';
import { describeTrigger } from '../describe';
import { shortTrigger } from '../panel';

function spec(expr: string) {
  const r = parseCron(expr);
  if (!r.ok) throw new Error(r.reason);
  return r.spec;
}
const say = (expr: string) => describeCron(spec(expr));
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('parseCron', () => {
  it('accepts lists, ranges, steps, names and aliases', () => {
    expect(spec('0 8,12,18 * * *').hours).toEqual([8, 12, 18]);
    expect(spec('0 8-18/5 * * *').hours).toEqual([8, 13, 18]);
    expect(spec('*/30 9 * * mon-fri').minutes).toEqual([0, 30]);
    expect(spec('0 9 * * mon-fri').weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(spec('0 9 1 JAN,jul *').months).toEqual([1, 7]);
    expect(spec('0 9 * * 7').weekdays).toEqual([0]);
    expect(parseCron('@daily')).toMatchObject({ ok: true, expression: '0 0 * * *' });
  });

  it('normalizes spaces', () => {
    expect(parseCron('  0   8 *  * * ')).toMatchObject({ ok: true, expression: '0 8 * * *' });
  });

  it.each(['', '0 8 * *', '60 8 * * *', '0 24 * * *', '0 8 32 * *', '0 8 * 13 *', '0 8 * * 8', 'a b c d e', '5-1 8 * * *', '0 8 */0 * *', '0,,5 8 * * *'])(
    'rejects %j',
    (expr) => expect(parseCron(expr).ok).toBe(false),
  );

  it('refuses more than 24 runs a day', () => {
    expect(parseCron('*/15 * * * *')).toMatchObject({ ok: false });
    expect(parseCron('0 * * * *').ok).toBe(true);
    expect(parseCron('*/30 8-18 * * *').ok).toBe(true); // 11 x 2 = 22
    expect(parseCron('*/30 8-19 * * *').ok).toBe(true); // 12 x 2 = 24
    expect(parseCron('*/30 8-20 * * *').ok).toBe(false); // 26
  });

  it('refuses a date that never happens', () => {
    expect(parseCron('0 8 31 2 *')).toMatchObject({ ok: false });
  });
});

describe('nextRuns', () => {
  it('lists the times of the day in order, strictly after now', () => {
    const runs = nextRuns(spec('0 8,12,18 * * *'), at(2026, 12, 8, 12, 0), 4);
    expect(runs.map(iso)).toEqual(['2026-12-08 18:00', '2026-12-09 08:00', '2026-12-09 12:00', '2026-12-09 18:00']);
  });

  it('skips weekends for mon-fri', () => {
    // 2026-12-11 is a Friday.
    const runs = nextRuns(spec('30 9 * * 1-5'), at(2026, 12, 11, 10, 0), 2);
    expect(runs.map(iso)).toEqual(['2026-12-14 09:30', '2026-12-15 09:30']);
  });

  it('matches day-of-month OR day-of-week when both are set', () => {
    // 1st of the month or a Monday.
    const runs = nextRuns(spec('0 8 1 * 1'), at(2026, 12, 8, 9, 0), 3);
    expect(runs.map(iso)).toEqual(['2026-12-14 08:00', '2026-12-21 08:00', '2026-12-28 08:00']);
  });

  it('finds 29 de fevereiro', () => {
    expect(iso(nextRuns(spec('0 0 29 2 *'), at(2026, 12, 8), 1)[0])).toBe('2028-02-29 00:00');
  });
});

describe('describeCron', () => {
  it.each([
    ['0 8,12,18 * * *', 'todo dia às 8h, 12h e 18h'],
    ['30 7 * * *', 'todo dia às 7h30'],
    ['0 9 * * 1-5', 'em dias úteis às 9h'],
    ['0 10 * * 6,0', 'nos fins de semana às 10h'],
    ['0 9 * * 1,3,5', 'toda segunda, quarta e sexta às 9h'],
    ['0 9 1 * *', 'no dia 1 do mês às 9h'],
    ['0 9 1,15 * *', 'nos dias 1 e 15 do mês às 9h'],
    ['0 9 * 1,7 *', 'todo dia, em janeiro e julho, às 9h'],
    ['0 * * * *', 'todo dia toda hora cheia'],
    ['0 */2 * * *', 'todo dia a cada 2 horas'],
    ['15 * * * *', 'todo dia a cada hora, no minuto 15'],
    ['0,30 9,17 * * *', 'todo dia às 9h, 9h30, 17h e 17h30'],
  ])('%s -> %s', (expr, text) => expect(say(expr)).toBe(text));
});

describe('cron in a time trigger', () => {
  const ctx = { placeIds: [] as string[] };
  const draft = (trigger: unknown) =>
    parseRoutineDraft({ name: 'Água', trigger, actions: [{ kind: 'notify', title: 'Beba água', text: 'Um copo' }] }, ctx as never);

  it('stores the normalized cron, the first time of day and no days', () => {
    const r = draft({ kind: 'time', cron: ' 0  8,12,18 * * * ', days: [1] });
    expect(r.ok && r.draft.trigger).toEqual({ kind: 'time', at: '08:00', days: [], cron: '0 8,12,18 * * *' });
  });

  it('reports why a cron is wrong', () => {
    const r = draft({ kind: 'time', cron: '*/5 * * * *' });
    expect(r.ok).toBe(false);
  });

  it('still works with at and days', () => {
    const r = draft({ kind: 'time', at: '07:00' });
    expect(r.ok && r.draft.trigger).toEqual({ kind: 'time', at: '07:00', days: [] });
  });

  it('describes the schedule in the list and on the detail screen', () => {
    const t = { kind: 'time' as const, at: '08:00', days: [], cron: '0 8,12,18 * * *' };
    expect(describeTrigger(t, { placeName: () => undefined })).toBe('Todo dia às 8h, 12h e 18h');
    expect(shortTrigger(t, { placeName: () => undefined })).toBe('todo dia às 8h, 12h e 18h');
    expect(firstTime(spec('0 8,12,18 * * *'))).toBe('08:00');
  });
});

describe('routines.cron tool', () => {
  const now = () => at(2026, 12, 8, 7, 0).getTime();
  it('describes and lists next runs', async () => {
    const r = await cronTool(now).run({ cron: '0 8,12,18 * * *', count: 2 }, {} as never);
    expect(r.ok).toBe(true);
    expect(r.reply).toContain('Todo dia às 8h, 12h e 18h');
    expect(r.reply).toContain('Hoje, 08:00; Hoje, 12:00');
  });

  it('explains an invalid cron', async () => {
    const r = await cronTool(now).run({ cron: 'foo' }, {} as never);
    expect(r.ok).toBe(false);
  });
});
