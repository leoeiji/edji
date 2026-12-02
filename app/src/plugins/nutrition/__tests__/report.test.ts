import { reportCsv, reportFileBase, reportHtml, TACO_CREDIT, type ReportInput } from '../report';
import { correctQuantity } from '../tools';
import { foodLine } from '../components/format';
import { DEFAULT_MEALS, type Entry, type Food, type Nutrients } from '../types';

const COLORS = { bg: 'white', surface: 'mist', text: 'pine', muted: 'moss', accent: 'pine' };
const n = (kcal: number, protein = 0, carbs = 0, fat = 0, fiber = 0): Nutrients => ({ kcal, protein, carbs, fat, fiber });
const GOALS = n(1860, 130, 200, 60, 25);

let id = 1;
const entry = (day: string, meal: string, name: string, nutrients: Nutrients, extra: Partial<Entry> = {}): Entry => ({
  id: id++,
  day,
  meal,
  time: '12:40',
  name,
  ref: 'taco:3',
  source: 'taco',
  grams: 100,
  portion: '4 colheres',
  assumed: false,
  nutrients,
  basis: { per: '100g', nutrients: n(128, 2.5, 28.1, 0.2, 1.6) },
  createdAt: 0,
  ...extra,
});

const input = (over: Partial<ReportInput> = {}): ReportInput => ({
  name: 'Marina Alves',
  from: '2026-11-29',
  to: '2026-12-01',
  today: '2026-12-01',
  generatedAt: '1 de dez, 21:14',
  planLabel: 'PDF de 10 de nov',
  goals: GOALS,
  days: [
    { day: '2026-11-29', entries: [entry('2026-11-29', 'Jantar', 'Pizza de muçarela', n(1369, 48, 193, 45, 6), { source: 'estimate', ref: null, portion: '4 fatias', grams: 400 })], goals: GOALS, meals: DEFAULT_MEALS },
    { day: '2026-11-30', entries: [], goals: GOALS, meals: DEFAULT_MEALS },
    { day: '2026-12-01', entries: [entry('2026-12-01', 'Almoço', 'Arroz "branco"; tipo 1', n(128, 2.5, 28.1, 0.2, 1.6), { assumed: true })], goals: GOALS, meals: DEFAULT_MEALS },
  ],
  includeMeals: true,
  ...over,
});

describe('reportHtml', () => {
  it('names the file by its period', () => {
    expect(reportFileBase('2026-11-25', '2026-12-01')).toBe('edji-nutricao-2026-11-25-a-2026-12-01');
  });

  it('has the name, the goals, the closed-day average and balance, and credits the TACO', () => {
    const html = reportHtml(input(), COLORS);
    expect(html).toContain('Marina Alves · Edji · Nutrição');
    expect(html).toContain('Metas do plano (PDF de 10 de nov)');
    // Only Sunday is closed: Monday has nothing, Tuesday is today.
    expect(html).toContain('nos 1 dia fechado com registro');
    expect(html).toContain('<b>Saldo do período:</b> 491 kcal');
    expect(html).toContain(TACO_CREDIT);
    expect(html).toContain('Terça, 1 (em aberto)');
  });

  it('marks assumed portions and estimates, escapes what the person typed, and can leave the meals out', () => {
    const html = reportHtml(input(), COLORS);
    expect(html).toContain('Pizza de muçarela 4 fatias, 400 g~');
    expect(html).toContain('Arroz &quot;branco&quot;; tipo 1 4 colheres, 100 g*');
    expect(html).toContain('Não anotadas: café da manhã, almoço, lanche, fora do plano.');
    expect(reportHtml(input({ includeMeals: false }), COLORS)).not.toContain('O que comi');
    expect(reportHtml(input({ name: null }), COLORS)).toContain('<span>Edji · Nutrição</span>');
  });
});

describe('reportCsv', () => {
  it('writes one line per item for a pt-BR spreadsheet', () => {
    const lines = reportCsv(input()).trim().split('\r\n');
    expect(lines[0]).toBe('data;hora;refeicao;alimento;porcao;gramas;kcal;proteina_g;carboidrato_g;gordura_g;fibra_g;origem;porcao_suposta');
    expect(lines[1]).toBe('2026-11-29;12:40;Jantar;Pizza de muçarela;4 fatias;400;1369;48;193;45;6;estimado;não');
    expect(lines[2]).toBe('2026-12-01;12:40;Almoço;"Arroz ""branco""; tipo 1";4 colheres;100;128;2,5;28,1;0,2;1,6;TACO;sim');
  });
});

describe('correctQuantity', () => {
  it('recomputes from the frozen basis and clears the assumed mark', () => {
    const e = entry('2026-12-01', 'Almoço', 'Arroz', n(128, 2.5, 28.1, 0.2, 1.6), { assumed: true });
    expect(correctQuantity(e, { grams: 150 })).toEqual(expect.objectContaining({ grams: 150, assumed: false, nutrients: n(192, 3.8, 42.2, 0.3, 2.4) }));
  });

  it('refuses an estimate without grams', () => {
    const e = entry('2026-12-01', 'Jantar', 'Pizza', n(1369), { basis: null });
    expect(correctQuantity(e, { grams: 300 })).toMatch(/apague e anote de novo/);
  });
});

describe('foodLine', () => {
  const food = (over: Partial<Food>): Food => ({ ref: 'user:1', name: 'X', source: 'user', basis: '100g', unitGrams: null, nutrients: n(393, 80, 8, 4, 0), trace: [], ...over });

  it('reads a food by its serving when it has one', () => {
    expect(foodLine(food({ serving: { name: 'scoop', grams: 30 }, origin: 'label' }))).toEqual({ detail: '1 scoop · 30 g · do rótulo', kcal: '118', per: 'por scoop' });
    expect(foodLine(food({ origin: 'recipe' }))).toEqual({ detail: 'por 100 g · receita', kcal: '393', per: 'por 100 g' });
    expect(foodLine(food({ basis: 'unit', unitGrams: 40, nutrients: n(145) }))).toEqual({ detail: '1 unidade · 40 g', kcal: '145', per: 'por unidade' });
    expect(foodLine(food({ basis: 'unit', unitName: 'pote', nutrients: n(95) }))).toEqual({ detail: '1 pote', kcal: '95', per: 'por pote' });
  });
});
