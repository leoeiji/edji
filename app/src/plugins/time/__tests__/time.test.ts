import type { PluginContext, Tool } from '@/core/plugin';
import { addMonths, businessDays, easter, isoWeek, nationalHolidays, weekdayFrom } from '../calendar';
import { timeTools } from '../tools';

// Terça, 01/12/2026, 14:30 in America/Sao_Paulo.
const NOW = new Date(2026, 11, 1, 14, 30).getTime();
const ctx = {} as PluginContext;
const tools = timeTools(() => NOW);
const tool = (name: string) => tools.find((t) => t.name === name) as Tool<Record<string, unknown>>;
const run = (name: string, params: Record<string, unknown>) => tool(name).run(params, ctx);

describe('calendar', () => {
  it('finds weekdays from a Tuesday', () => {
    expect(weekdayFrom('2026-12-01', 5, 'next')).toBe('2026-12-04'); // "sexta" → esta sexta
    expect(weekdayFrom('2026-12-01', 5, 'next_week')).toBe('2026-12-11'); // "sexta da semana que vem"
    expect(weekdayFrom('2026-12-01', 2, 'next')).toBe('2026-12-08'); // "terça que vem" never today
    expect(weekdayFrom('2026-12-01', 1, 'last')).toBe('2026-11-30'); // "segunda passada"
    expect(weekdayFrom('2026-12-01', 1, 'this_week')).toBe('2026-11-30');
    expect(weekdayFrom('2026-12-06', 0, 'this_week')).toBe('2026-12-06'); // the week ends on Sunday
  });

  it('clamps month arithmetic to shorter months and leap years', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });

  it('computes Easter and the national holidays', () => {
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    const days = nationalHolidays(2026);
    expect(days.find((h) => h.name === 'Sexta-feira Santa')?.day).toBe('2026-04-03');
    expect(days.find((h) => h.name === 'Corpus Christi')).toEqual({ day: '2026-06-04', name: 'Corpus Christi', optional: true });
    expect(days.some((h) => h.day === '2026-11-20')).toBe(true);
    expect(nationalHolidays(2023).some((h) => h.day === '2023-11-20')).toBe(false);
  });

  it('counts business days without weekends and national holidays', () => {
    expect(businessDays('2026-11-30', '2026-12-04')).toBe(5);
    expect(businessDays('2026-12-21', '2026-12-31')).toBe(8); // Christmas on a Friday
  });

  it('numbers ISO weeks across the year end', () => {
    expect(isoWeek('2026-12-01')).toBe(49);
    expect(isoWeek('2027-01-01')).toBe(53);
  });
});

describe('time tools', () => {
  it('resolves "sexta que vem" to a date the app computed', async () => {
    expect(await run('time.resolve', { weekday: 'sexta', which: 'next' })).toEqual({ ok: true, reply: '2026-12-04 (sexta-feira, 04/12/2026), daqui a 3 dias.' });
  });

  it('resolves "dia 5" and "daqui a três semanas"', async () => {
    expect((await run('time.resolve', { day: 5 })).reply).toMatch(/^2026-12-05/);
    expect((await run('time.resolve', { offsetWeeks: 3 })).reply).toBe('2026-12-22 (terça-feira, 22/12/2026), daqui a 3 semanas.');
    expect((await run('time.resolve', { offsetDays: -1 })).reply).toBe('2026-11-30 (segunda-feira, 30/11/2026), há 1 dia.');
  });

  it('refuses a day that does not exist', async () => {
    expect(await run('time.resolve', { day: 31, month: 2 })).toEqual({ ok: false, reply: 'Esse dia não existe nesse mês.' });
    expect((await run('time.resolve', { base: '2026-02-30' })).ok).toBe(false);
  });

  it('counts how long until a date and until a time', async () => {
    expect((await run('time.between', { to: '2026-12-25' })).reply).toBe('3 semanas e 3 dias (24 dias); 18 dias úteis contando as duas pontas.');
    expect(await run('time.between', { to: '18:00' })).toEqual({ ok: true, reply: 'Faltam 3 h e 30 min.' });
    expect(await run('time.between', { to: '09:00' })).toEqual({ ok: true, reply: 'Já passou: foi há 5 h e 30 min.' });
  });

  it('adds time across midnight', async () => {
    expect(await run('time.add', { minutes: 40 })).toEqual({ ok: true, reply: '15:10 de hoje.' });
    expect(await run('time.add', { at: '23:30', hours: 2 })).toEqual({ ok: true, reply: '01:30 de quarta-feira, 02/12/2026.' });
  });

  it('describes a day, holidays included', async () => {
    expect((await run('time.calendar', { date: '2026-12-25' })).reply).toContain('feriado nacional: Natal');
    expect((await run('time.calendar', {})).reply).toContain('o mês termina em 2026-12-31');
    expect((await run('time.holidays', { year: 2026 })).reply.split('\n')).toHaveLength(14);
  });
});
