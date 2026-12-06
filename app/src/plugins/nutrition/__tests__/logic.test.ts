import { TACO } from '../data/taco';
import { ALIASES, searchFoods, tacoById } from '../foods';
import { resolveMeal } from '../meals';
import { implausiblePer100g, scale, sum } from '../nutrients';
import { barShare, dayView, diaryRows, planLine, remaining, weekView } from '../stats';
import { DEFAULT_MEALS, OUTSIDE_PLAN, type Entry, type Nutrients, type PlanMeal } from '../types';

const n = (kcal: number | null, protein: number | null = 0, carbs: number | null = 0, fat: number | null = 0, fiber: number | null = 0): Nutrients => ({ kcal, protein, carbs, fat, fiber });

let nextId = 1;
const entry = (day: string, meal: string, nutrients: Nutrients, time = '12:00'): Entry => ({
  id: nextId++,
  day,
  meal,
  time,
  name: 'x',
  ref: null,
  source: 'estimate',
  grams: null,
  portion: null,
  assumed: false,
  nutrients,
  basis: null,
  createdAt: 0,
});

const PLAN: PlanMeal[] = [
  { name: 'Café da manhã', time: '07:00', description: null, kcal: 380 },
  { name: 'Lanche da manhã', time: '10:00', description: null, kcal: 180 },
  { name: 'Almoço', time: '12:30', description: null, kcal: 520 },
  { name: 'Lanche da tarde', time: '16:00', description: null, kcal: 260 },
  { name: 'Jantar', time: '19:30', description: null, kcal: 420 },
  { name: 'Ceia', time: '22:00', description: null, kcal: 100 },
];

describe('TACO data', () => {
  it('has the 597 foods of the 4th edition, with values checked against the official sheet', () => {
    expect(TACO).toHaveLength(597);
    const arroz = tacoById(3)!;
    expect(arroz.name).toBe('Arroz, tipo 1, cozido');
    expect(arroz.nutrients).toEqual({ kcal: 128, protein: 2.5, carbs: 28.1, fat: 0.2, fiber: 1.6 });
    expect(tacoById(561)!.nutrients.kcal).toBe(76); // Feijão, carioca, cozido
  });

  it('never reads "not analysed" as zero, and keeps trace apart', () => {
    expect(tacoById(410)!.nutrients.fiber).toBeNull(); // grilled chicken: NA
    expect(tacoById(450)!.nutrients.kcal).toBeNull(); // yogurt marked for reanalysis
    const banana = tacoById(182)!;
    expect(banana.trace).toEqual([]);
    expect(TACO.some((r) => r.includes('tr'))).toBe(true);
  });

  it('points every alias at a food that exists', () => {
    for (const [said, name] of Object.entries(ALIASES)) expect([said, TACO.some((r) => r[1] === name)]).toEqual([said, true]);
  });
});

describe('searchFoods', () => {
  it('finds what people say, not the table names', () => {
    expect(searchFoods('arroz branco')[0].name).toBe('Arroz, tipo 1, cozido');
    expect(searchFoods('macaxeira')[0].name).toBe('Mandioca, cozida');
    expect(searchFoods('feijão')[0].name).toBe('Feijão, carioca, cozido');
    expect(searchFoods('frango grelhado')[0].name).toBe('Frango, peito, sem pele, grelhado');
    expect(searchFoods('ovos')[0].name).toMatch(/^Ovo, de galinha/);
  });

  it('prefers cooked forms unless a state was said', () => {
    expect(searchFoods('batata doce')[0].name).toBe('Batata, doce, cozida');
    expect(searchFoods('cenoura crua')[0].name).toBe('Cenoura, crua');
  });

  it('lists the person\'s own foods first and finds nothing for what the table lacks', () => {
    const own = [{ ref: 'user:1', name: 'Pão da padaria', source: 'user' as const, basis: 'unit' as const, unitGrams: 50, nutrients: n(140), trace: [] }];
    expect(searchFoods('pão', own)[0].ref).toBe('user:1');
    expect(searchFoods('whey')).toEqual([]);
  });
});

describe('nutrients', () => {
  it('scales per 100 g and keeps unknown as unknown', () => {
    expect(scale(n(128, 2.5, 28.1, 0.2, null), 1.2)).toEqual(n(154, 3, 33.7, 0.2, null));
  });

  it('sums the known part and says which nutrients are partial', () => {
    const { total, partial } = sum([n(100, 10, 0, 0, null), n(50, 5, 0, 0, 2)]);
    expect(total).toEqual(n(150, 15, 0, 0, 2));
    expect(partial).toEqual(['fiber']);
  });

  it('flags labels whose numbers do not hold together', () => {
    expect(implausiblePer100g(n(128, 2.5, 28.1, 0.2))).toBeNull();
    expect(implausiblePer100g(n(900, 2.5, 28.1, 0.2))).toMatch(/não batem/);
    expect(implausiblePer100g(n(300, 60, 60, 0))).toMatch(/passam de 100 g/);
  });
});

describe('resolveMeal', () => {
  it('takes the exact name, and decides repeated names by the time', () => {
    expect(resolveMeal('almoço', null, PLAN)).toBe('Almoço');
    expect(resolveMeal('lanche', '10:20', PLAN)).toBe('Lanche da manhã');
    expect(resolveMeal('lanche', '15:40', PLAN)).toBe('Lanche da tarde');
    expect(resolveMeal('lanche da tarde', '09:00', PLAN)).toBe('Lanche da tarde');
    expect(resolveMeal('café', null, PLAN)).toBe('Café da manhã');
    expect(resolveMeal('janta', null, PLAN)).toBe('Jantar');
  });

  it('uses the time when no meal was said, and "Fora do plano" for the rest', () => {
    expect(resolveMeal(null, '22:30', PLAN)).toBe('Ceia');
    expect(resolveMeal(null, '03:00', PLAN)).toBe(OUTSIDE_PLAN);
    expect(resolveMeal('brunch', '11:00', PLAN)).toBe(OUTSIDE_PLAN);
    expect(resolveMeal('lanche', '16:10', DEFAULT_MEALS)).toBe('Lanche');
  });
});

describe('dayView', () => {
  it('keeps every meal of the plan and "Fora do plano", empty ones included, in order', () => {
    const v = dayView('2026-12-01', [entry('2026-12-01', 'Almoço', n(471), '12:40')], PLAN, n(1860, 130, 200, 60, 25));
    expect(v.rows.map((r) => r.meal)).toEqual([...PLAN.map((m) => m.name), OUTSIDE_PLAN]);
    expect(v.rows[2]).toEqual(expect.objectContaining({ time: '12:40', goalKcal: 520 }));
    expect(v.rows[0].entries).toEqual([]);
    expect(v.total.kcal).toBe(471);
  });

  it('moves items of a meal the plan no longer has to "Fora do plano", so nothing disappears', () => {
    const v = dayView('2026-12-01', [entry('2026-12-01', 'Merenda', n(90))], PLAN, null);
    expect(v.rows.at(-1)!.entries).toHaveLength(1);
  });
});

describe('weekView', () => {
  const goals = n(1860, 130, 200, 60, 25);
  const day = (d: string, kcal: number | null) => ({ day: d, entries: kcal === null ? [] : [entry(d, 'Almoço', n(kcal, 100, 200, 60, 20))], goals });

  it('averages and balances only closed days: not today, not days with nothing logged', () => {
    const w = weekView([day('2026-11-28', null), day('2026-11-29', 2242), day('2026-11-30', 1880), day('2026-12-01', 873)], '2026-12-01');
    expect(w.closedDays).toBe(2);
    expect(w.average.kcal).toBe(2061);
    expect(w.balance).toEqual({ goal: 3720, logged: 4122, value: -402, days: 2 });
  });

  it('has no balance without goals', () => {
    expect(weekView([{ ...day('2026-11-30', 1880), goals: null }], '2026-12-01').balance).toBeNull();
  });
});

describe('bars and what is left', () => {
  it('puts the goal at 80% of the bar, so going past it shows', () => {
    expect(barShare(65, 130)).toBeCloseTo(0.4);
    expect(barShare(276, 200)).toBe(1);
    expect(barShare(70, null)).toBe(0);
  });

  it('says what is left without scolding, fiber as a minimum', () => {
    const text = remaining(n(873, 70, 83, 29, 30), n(1860, 130, 200, 60, 25));
    expect(text).toContain('faltam 60 g de proteína');
    expect(text).toContain('fibra mínima atingida');
    expect(remaining(n(2242, 0, 276, 0, 0), n(1860, null, 200, null, null))).toBe('energia passou 382 kcal; carboidrato passou 76 g.');
    expect(remaining(n(100), null)).toMatch(/Sem plano/);
  });
});

describe('diary', () => {
  it('lists the plan meals, hides an empty "Fora do plano" and marks the next meal only today', () => {
    const v = dayView('2026-12-06', [entry('2026-12-06', 'Café da manhã', n(400)), entry('2026-12-06', 'Almoço', n(800))], PLAN, null);
    const rows = diaryRows(v, true);
    expect(rows.map((r) => r.meal)).not.toContain(OUTSIDE_PLAN);
    expect(rows.map((r) => r.state)).toEqual(['logged', 'empty', 'logged', 'next', 'empty', 'empty']);
    expect(diaryRows(v, false).some((r) => r.state === 'next')).toBe(false);
  });

  it('shows "Fora do plano" once something is in it', () => {
    const v = dayView('2026-12-06', [entry('2026-12-06', OUTSIDE_PLAN, n(200))], PLAN, null);
    const rows = diaryRows(v, true);
    expect(rows[rows.length - 1]).toMatchObject({ meal: OUTSIDE_PLAN, state: 'logged' });
    expect(rows[0].state).toBe('empty');
  });

  it('starts with the first meal when nothing was logged', () => {
    expect(diaryRows(dayView('2026-12-06', [], PLAN, null), true)[0].state).toBe('next');
  });

  it('says the plan in one line', () => {
    expect(planLine({ goals: n(1860), meals: PLAN.slice(0, 5), startsOn: '2026-11-10' })).toBe('1.860 kcal · 5 refeições · desde 10 nov');
    expect(planLine({ goals: n(null), meals: [], startsOn: null })).toBe('sem meta de kcal');
  });
});
