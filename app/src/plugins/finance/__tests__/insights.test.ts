import { buildMonthDashboard, categoryDetail, dayDetail, daypartOf, fixedIdsOf, hasTime } from '../insights';
import type { Transaction } from '../transaction';

let nextId = 1;
/** An invented entry; [month] is 1-12, amounts in reais, [time] "HH:MM" (noon is a bare date). */
function tx(
  month: number,
  day: number,
  reais: number,
  description: string,
  category: [number, string] | null,
  time = '12:00',
  direction: 'out' | 'in' = 'out',
  year = 2026,
): Transaction {
  const [h, m] = time.split(':').map(Number);
  return {
    id: nextId++,
    amountCents: Math.round(reais * 100),
    direction,
    description,
    account: null,
    occurredAt: new Date(year, month - 1, day, h, m).getTime(),
    source: 'routine',
    categoryId: category?.[0] ?? null,
    category: category?.[1] ?? null,
  };
}

const CASA: [number, string] = [1, 'Casa'];
const DELIVERY: [number, string] = [2, 'Delivery'];
const MERCADO: [number, string] = [3, 'Mercado'];
const CAFE: [number, string] = [4, 'Café'];
/** Thursday, 26 Nov 2026, 18:00. November 2026 starts on a Sunday. */
const NOW = new Date(2026, 10, 26, 18, 0).getTime();

const SEPTEMBER = [tx(9, 5, 2400, 'ALUGUEL APTO', CASA), tx(9, 3, 300, 'MERCADO BOM PRECO', MERCADO)];
const OCTOBER = [tx(10, 5, 2400, 'ALUGUEL APTO', CASA), tx(10, 4, 50, 'PIZZARIA FORNO', DELIVERY)];
const NOVEMBER = [
  tx(11, 5, 2400, 'ALUGUEL APTO', CASA),
  ...[3, 6, 10, 12, 20].map((d) => tx(11, d, 50, 'PIZZARIA FORNO', DELIVERY, '20:30')),
  tx(11, 8, 300, 'MERCADO BOM PRECO', MERCADO, '10:00'),
  ...[2, 3, 4, 5].map((d) => tx(11, d, 10, 'CAFE DA ESQUINA', CAFE, '08:15')),
  tx(11, 5, 7800, 'Salário', null, '09:00', 'in'),
  tx(11, 28, 99, 'PIZZARIA FORNO', DELIVERY, '20:00'), // after today: not counted yet
];

const dashboard = () => buildMonthDashboard(NOVEMBER, 2026, 11, NOW, OCTOBER, SEPTEMBER);

describe('buildMonthDashboard', () => {
  it('sums the month so far, keeping recurring charges apart, and projects the end at this pace', () => {
    const d = dashboard();
    expect(d).toMatchObject({ isCurrent: true, daysPassed: 26, totalDays: 30, firstWeekday: 0 });
    expect(d.spentCents).toBe(299000);
    expect(d.fixedCents).toBe(240000);
    expect(d.dailyCents).toBe(59000);
    expect(d.perDayCents).toBe(Math.round(59000 / 26));
    expect(d.projectionCents).toBe(Math.round((59000 / 26) * 30) + 240000);
    expect(d.fixed).toEqual([{ description: 'ALUGUEL APTO', cents: 240000, day: 5 }]);
  });

  it('draws one bar per day, with the fixed charge marked and out of the scale', () => {
    const d = dashboard();
    expect(d.days).toHaveLength(30);
    expect(d.days[7]).toMatchObject({ day: 8, weekday: 0, cents: 30000, height: 1, empty: false });
    expect(d.days[4]).toMatchObject({ day: 5, cents: 1000, hasFixed: true, height: 1000 / 30000 });
    expect(d.days[0]).toMatchObject({ day: 1, empty: true, cents: 0 });
    expect(d.days[27]).toMatchObject({ day: 28, future: true, cents: 0, empty: false });
    expect(d.freeDays).toBe(17);
  });

  it('splits the day-to-day money by category, biggest first and without a category last', () => {
    const loose = [...NOVEMBER, tx(11, 9, 400, 'LOJA X', null, '15:00')];
    const d = buildMonthDashboard(loose, 2026, 11, NOW, OCTOBER, SEPTEMBER);
    expect(d.categories.map((c) => [c.name, c.cents, c.count, c.uncategorized])).toEqual([
      ['Mercado', 30000, 1, false],
      ['Delivery', 25000, 5, false],
      ['Café', 4000, 4, false],
      ['Sem categoria', 40000, 1, true],
    ]);
    expect(d.categoriesHeadline).toBe('Mercado levou 30% do dia a dia.');
    expect(dashboard().categoriesHeadline).toBe('Mercado levou 51% do dia a dia.');
  });

  it('marks the days each category showed up, darker on its heaviest', () => {
    const r: [number, string] = [5, 'Restaurante'];
    const month = [tx(11, 2, 20, 'A', r), tx(11, 3, 20, 'B', r), tx(11, 9, 90, 'C', r), tx(11, 10, 20, 'D', r), tx(11, 10, 15, 'E', r)];
    const [slice] = buildMonthDashboard(month, 2026, 11, NOW).categories;
    expect(slice.days.slice(0, 10)).toEqual([0, 1, 1, 0, 0, 0, 0, 0, 2, 1]);
    expect(dashboard().categories.find((c) => c.name === 'Mercado')!.days[7]).toBe(1);
  });

  it('adds up the weekdays and the parts of the day, leaving fixed charges and entries without time out', () => {
    const d = dashboard();
    expect(d.weekdays).toEqual([30000, 1000, 11000, 1000, 6000, 10000, 0]);
    expect(d.weekdaysHeadline).toBe('Domingo leva 51% do dia a dia.');
    expect(d.dayparts.map((p) => [p.key, p.cents])).toEqual([
      ['dawn', 0],
      ['morning', 34000],
      ['afternoon', 0],
      ['night', 25000],
    ]);
    expect(d.untimed).toBe(0);
    const bare = buildMonthDashboard([tx(11, 9, 40, 'FEIRA', MERCADO)], 2026, 11, NOW);
    expect(bare.untimed).toBe(1);
    expect(bare.dayparts.every((p) => p.cents === 0)).toBe(true);
  });

  it('lists the biggest day-to-day purchases, the newest first on a tie', () => {
    expect(dashboard().biggest.map((t) => [t.description, new Date(t.occurredAt).getDate()])).toEqual([
      ['MERCADO BOM PRECO', 8],
      ['PIZZARIA FORNO', 20],
      ['PIZZARIA FORNO', 12],
    ]);
  });

  it('reads a past month whole, with no projection', () => {
    const d = buildMonthDashboard(OCTOBER, 2026, 10, NOW);
    expect(d).toMatchObject({ isCurrent: false, daysPassed: 31, projectionCents: null, fixedCents: 0, spentCents: 245000 });
    expect(d.days.some((x) => x.future)).toBe(false);
  });

  it('says nothing about an empty month', () => {
    const d = buildMonthDashboard([], 2026, 11, NOW);
    expect(d).toMatchObject({ spentCents: 0, categories: [], categoriesHeadline: null, weekdaysHeadline: null, biggest: [], freeDays: 26 });
  });

  it('needs three months to call something recurring', () => {
    const pharmacy = (m: number, reais: number) => tx(m, 14, reais, 'FARMACIA CENTRAL', [7, 'Saúde']);
    const now = [pharmacy(11, 92.1)];
    expect(buildMonthDashboard(now, 2026, 11, NOW, [pharmacy(10, 86.4)]).fixed).toEqual([]);
    const visitedTwice = [pharmacy(9, 40), tx(9, 20, 40, 'FARMACIA CENTRAL', [7, 'Saúde'])];
    expect(buildMonthDashboard(now, 2026, 11, NOW, [pharmacy(10, 86.4)], visitedTwice).fixed).toEqual([]);
    expect(buildMonthDashboard(now, 2026, 11, NOW, [pharmacy(10, 86.4)], [pharmacy(9, 30)]).fixed).toEqual([]);
    expect(buildMonthDashboard(now, 2026, 11, NOW, [pharmacy(10, 86.4)], [pharmacy(9, 90)]).fixed).toEqual([
      { description: 'FARMACIA CENTRAL', cents: 9210, day: 14 },
    ]);
  });
});

describe('dayDetail', () => {
  it('opens a day with its entries by time and its split by category', () => {
    const d = dayDetail(dashboard(), NOVEMBER, 5);
    expect(d.entries.map((t) => t.description)).toEqual(['CAFE DA ESQUINA', 'Salário', 'ALUGUEL APTO']);
    expect(d.outCents).toBe(241000);
    expect(d.categories.map((c) => [c.name, c.cents])).toEqual([
      ['Casa', 240000],
      ['Café', 1000],
    ]);
    expect(d.weekday).toBe(4);
    expect(d.note).toBeNull();
  });

  it('notes the heaviest day and a day with nothing out', () => {
    expect(dayDetail(dashboard(), NOVEMBER, 8).note).toBe('O dia mais pesado do mês até agora. A média é R$ 23 por dia.');
    expect(dayDetail(dashboard(), NOVEMBER, 1).note).toBe('Nada saiu neste dia.');
  });
});

describe('categoryDetail', () => {
  it('shows a category: total, average, days, places and entries, without fixed charges', () => {
    const fixed = fixedIdsOf(NOVEMBER, OCTOBER, SEPTEMBER);
    const c = categoryDetail(dashboard(), NOVEMBER, '2', fixed);
    expect(c).toMatchObject({ name: 'Delivery', cents: 25000, count: 5, avgCents: 5000, uncategorized: false });
    expect(c.share).toBeCloseTo(250 / 590);
    expect(c.days[2]).toMatchObject({ cents: 5000, future: false });
    expect(c.days[27]).toMatchObject({ cents: 0, future: true, level: 0 });
    expect(c.merchants).toEqual([{ description: 'PIZZARIA FORNO', count: 5, cents: 25000, lastAt: new Date(2026, 10, 20, 20, 30).getTime() }]);
    expect(c.entries).toHaveLength(5);
    expect(categoryDetail(dashboard(), NOVEMBER, '1', fixed).count).toBe(0);
  });

  it('says on which weekday a category shows up most, only when one stands out', () => {
    const r: [number, string] = [5, 'Restaurante'];
    const month = [7, 14, 21, 9].map((d) => tx(11, d, 40, 'CANTINA', r, '13:00'));
    const d = buildMonthDashboard(month, 2026, 11, NOW);
    expect(categoryDetail(d, month, '5', new Set()).whenHeadline).toBe('Mais no sábado: 3 de 4 compras.');
    expect(categoryDetail(dashboard(), NOVEMBER, '2', new Set()).whenHeadline).toBeNull();
  });

  it('shows the entries without a category under "Sem categoria"', () => {
    const month = [tx(11, 9, 40, 'LOJA X', null, '15:00')];
    const c = categoryDetail(buildMonthDashboard(month, 2026, 11, NOW), month, '', new Set());
    expect(c).toMatchObject({ name: 'Sem categoria', uncategorized: true, count: 1 });
  });
});

describe('time of an entry', () => {
  it('treats noon on the dot as a bare date', () => {
    expect(hasTime(tx(11, 1, 1, 'X', null, '12:00'))).toBe(false);
    expect(hasTime(tx(11, 1, 1, 'X', null, '12:01'))).toBe(true);
  });

  it('places hours in parts of the day', () => {
    expect([0, 5, 6, 11, 12, 17, 18, 23].map(daypartOf)).toEqual(['dawn', 'dawn', 'morning', 'morning', 'afternoon', 'afternoon', 'night', 'night']);
  });
});
