import { applyMigrations } from '@/core/db';
import type { PluginContext, Tool } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import { FINANCE_MIGRATIONS } from '../store';
import { financeTools } from '../tools';
import { parseOccurredAt } from '../transaction';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const NOW = new Date(2026, 11, 1, 6, 0).getTime();
const tools = Object.fromEntries(financeTools(() => NOW).map((t) => [t.name, t])) as Record<string, Tool>;

async function setup(upTo = Infinity) {
  const db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, 'finance', FINANCE_MIGRATIONS.filter((m) => m.version <= upTo));
  const ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] } as unknown as PluginContext;
  return { db, ctx };
}

describe('finance dates', () => {
  it('runs in a time zone behind UTC, or these tests would prove nothing', () => {
    expect(new Date(2026, 10, 1).getTimezoneOffset()).toBe(180);
  });

  it('reads a bare date as that local day, and an offset as the exact instant', () => {
    expect(parseOccurredAt('2026-11-01')).toBe(new Date(2026, 10, 1, 12).getTime());
    expect(parseOccurredAt('2026-11-01T00:30')).toBe(new Date(2026, 10, 1, 0, 30).getTime());
    expect(parseOccurredAt('2026-11-01 08:15:30')).toBe(new Date(2026, 10, 1, 8, 15, 30).getTime());
    expect(parseOccurredAt('2026-11-01T12:00:00-03:00')).toBe(Date.UTC(2026, 10, 1, 15));
    expect(parseOccurredAt('2026-11-01T12:00:00+0530')).toBe(Date.UTC(2026, 10, 1, 6, 30));
    expect(parseOccurredAt(' 2026-11-01T00:00:00Z ')).toBe(Date.UTC(2026, 10, 1));
    // As Android writes a routine's input.posted_at.
    expect(parseOccurredAt('2026-11-26T10:30:00.123Z')).toBe(Date.UTC(2026, 10, 26, 10, 30, 0, 123));
  });

  it('refuses days that do not exist and formats that are not ISO 8601', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '2026-11-01T24:00', '2026-11-01T10:00+99:00', '01/11/2026', '2026-11', 'ontem']) {
      expect([bad, parseOccurredAt(bad)]).toEqual([bad, null]);
    }
  });

  it.each(['2026-11-01', '2026-11-01T12:00:00-03:00'])('counts an entry dated %s in November', async (occurredAt) => {
    const { ctx } = await setup();
    await tools['finance.add'].run({ amount: 100, direction: 'out', description: 'Teste dia 1', occurredAt }, ctx);
    expect((await tools['finance.summary'].run({ month: '2026-11' }, ctx)).reply).toContain('gastos R$ 100,00');
    expect((await tools['finance.summary'].run({ month: '2026-10' }, ctx)).reply).toBe('Nada registrado em outubro de 2026.');
    expect((await tools['finance.recent'].run({ month: '2026-11' }, ctx)).reply).toContain('2026-11-01T12:00:00-03:00');
  });

  it('reaches older entries by month and by skipping the newest', async () => {
    const { ctx } = await setup();
    for (const day of ['2026-10-31', '2026-11-01', '2026-11-02', '2026-12-01']) {
      await tools['finance.add'].run({ amount: 1, direction: 'out', description: day, occurredAt: day }, ctx);
    }
    const november = (await tools['finance.recent'].run({ month: '2026-11', skip: 1 }, ctx)).reply.split('\n');
    expect(november).toHaveLength(1);
    expect(november[0]).toContain('em 2026-11-01');
    expect((await tools['finance.recent'].run({ month: '2026-11', skip: 2 }, ctx)).reply).toBe('Não há mais registros.');
    expect((await tools['finance.recent'].run({ month: '', limit: 20 }, ctx)).reply.split('\n')).toHaveLength(4);
    expect((await tools['finance.recent'].run({ month: 'novembro' }, ctx)).ok).toBe(false);
  });

  it('moves entries saved at UTC midnight to the day that was meant, and no others', async () => {
    const { db } = await setup(2);
    const evening = new Date(2026, 9, 31, 21, 0, 0, 1).getTime();
    const stored = [Date.UTC(2026, 10, 1), Date.UTC(2027, 0, 1), evening];
    for (const [i, at] of stored.entries()) {
      await db.runAsync(
        "INSERT INTO finance_transactions (amount_cents, direction, description, occurred_at, source, created_at) VALUES (1, 'out', ?, ?, ?, 0)",
        String(i),
        at,
        i === 1 ? 'routine' : 'agent',
      );
    }
    await applyMigrations(db, 'finance', FINANCE_MIGRATIONS);
    const rows = await db.getAllAsync<{ occurred_at: number }>('SELECT occurred_at FROM finance_transactions ORDER BY id');
    expect(rows.map((r) => r.occurred_at)).toEqual([
      new Date(2026, 10, 1, 12).getTime(),
      new Date(2027, 0, 1, 12).getTime(),
      evening,
    ]);
  });
});
