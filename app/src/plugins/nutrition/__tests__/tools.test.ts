import { applyMigrations } from '@/core/db';
import type { PluginContext, Tool } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import { activatePlan, draftPlan, entriesBetween, listOwnFoods, NUTRITION_MIGRATIONS, planOn } from '../store';
import { nutritionTools } from '../tools';
import { DEFAULT_MEALS } from '../types';
import { surfaceText } from '@/core/a2ui/text';
import { fromEnvelope, toEnvelope } from '@/core/a2ui/validate';
import { MEAL, NUTRITION_SPECS, SUMMARY } from '../cards';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

// Terça, 01/12/2026, 12:40.
const NOW = new Date(2026, 11, 1, 12, 40).getTime();
const tools = Object.fromEntries(nutritionTools(() => NOW).map((t) => [t.name, t])) as Record<string, Tool<Record<string, unknown>>>;

async function setup() {
  const db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, 'nutrition', NUTRITION_MIGRATIONS);
  const ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] } as unknown as PluginContext;
  return { db, ctx };
}

const run = (ctx: PluginContext, name: string, params: Record<string, unknown>) => tools[name].run(params, ctx);

const DRAFT = {
  label: 'PDF de 10 de nov',
  kcal: 1860,
  protein: 130,
  carbs: 200,
  fat: 60,
  fiber: 25,
  meals: [
    { name: 'Café da manhã', time: '07:00', description: 'Omelete, pão integral e fruta', kcal: 380 },
    { name: 'Almoço', time: '12:30', description: 'Arroz, feijão, frango e salada', kcal: 520 },
    { name: 'Jantar', time: '19:30', description: 'Peixe, batata-doce e legumes', kcal: 420 },
  ],
  notes: ['Salada à vontade no almoço e no jantar.'],
};

describe('nutrition tools', () => {
  it('keeps every turn that calls them out of the memory; only the reminder is a routine action', () => {
    for (const t of Object.values(tools)) expect([t.name, t.keepOutOfMemory]).toEqual([t.name, true]);
    expect(Object.values(tools).filter((t) => t.routineAction).map((t) => t.name)).toEqual(['nutrition.remind_if_missing']);
  });

  it('reminds only when the meal is still empty today', async () => {
    const { ctx } = await setup();
    const empty = await run(ctx, 'nutrition.remind_if_missing', { meal: 'almoço' });
    expect(empty).toEqual({ ok: true, reply: 'Almoço vazio.', notify: 'Almoço ainda está vazio hoje. Toque para contar o que comeu.' });
    await run(ctx, 'nutrition.log', { meal: 'almoço', items: [{ name: 'Arroz', ref: 'taco:3', grams: 100 }] });
    expect(await run(ctx, 'nutrition.remind_if_missing', { meal: 'almoço' })).toEqual({ ok: true, reply: 'Almoço já anotado hoje.' });
  });

  it('logs "almocei arroz e feijão" with numbers the app computed from TACO', async () => {
    const { db, ctx } = await setup();
    const r = await run(ctx, 'nutrition.log', {
      meal: 'almoço',
      items: [
        { name: 'Arroz branco', ref: 'taco:3', grams: 100, portion: '4 colheres', assumed: true },
        { name: 'Feijão', ref: 'taco:561', grams: 90, portion: '1 concha', assumed: true },
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.reply).toContain('Anotado em Almoço: 196 kcal');
    expect(r.reply).toContain('Porção suposta: Arroz branco 4 colheres, Feijão 1 concha. Pergunte as quantidades');
    const saved = await entriesBetween(db, '2026-12-01', '2026-12-01');
    expect(saved.map((e) => [e.name, e.meal, e.time, e.grams, e.assumed, e.nutrients.kcal])).toEqual([
      ['Arroz branco', 'Almoço', '12:40', 100, true, 128],
      ['Feijão', 'Almoço', '12:40', 90, true, 68],
    ]);
    expect(ctx.notifyChanged).toHaveBeenCalled();
  });

  it('shows what was logged and the day in a card made of its own components', async () => {
    const { ctx } = await setup();
    const cafe = await run(ctx, 'nutrition.log', { meal: 'café', time: '08:00', items: [{ name: 'Pão', estimate: { kcal: 150 } }] });
    expect(cafe.ok).toBe(true);
    const r = await run(ctx, 'nutrition.log', {
      meal: 'almoço',
      items: [
        { name: 'Arroz branco', ref: 'taco:3', grams: 100, portion: '4 colheres', assumed: true },
        { name: 'Feijão', ref: 'taco:561', grams: 90 },
      ],
    });
    expect(r.surface?.components.map((c) => c.component)).toEqual(['Column', 'nutrition.Meal', 'nutrition.Summary']);
    const lines = surfaceText(r.surface!, NUTRITION_SPECS).split('\n');
    expect(lines.slice(0, 3)).toEqual(['Almoço 12:40', 'Arroz branco (100 g · 4 colheres · porção suposta): 128 kcal', 'Feijão (90 g): 68 kcal']);
    // The day's total counts breakfast too, not only what was just logged.
    expect(lines[3]).toMatch(/^Total: 346 kcal/);
    // Stored and read back, the props stay as the plugin built them.
    expect(fromEnvelope(toEnvelope(r.surface!))).toEqual(r.surface);
  });

  it('always fits its cards, so a long meal never fails after it was saved', async () => {
    const { db, ctx } = await setup();
    const long = (i: number) => ({ name: `Item ${i} ${'muito comprido '.repeat(5)}`.slice(0, 80), ref: 'taco:3', grams: 100, portion: 'p'.repeat(40), assumed: true });
    for (const meal of ['almoço', 'jantar', 'lanche']) {
      const r = await run(ctx, 'nutrition.log', { meal, items: Array.from({ length: 12 }, (_, i) => long(i)) });
      expect([r.ok, r.surface?.components.length]).toEqual([true, 3]);
    }
    expect((await entriesBetween(db, '2026-12-01', '2026-12-01')).length).toBe(36);
    const day = await run(ctx, 'nutrition.day', {});
    expect(surfaceText(day.surface!, NUTRITION_SPECS)).toContain('Almoço: Item 0 muito comprido');
  });

  it('refuses props its components do not take', () => {
    expect(MEAL.validate({ meal: '', items: [] })).toMatch(/meal/);
    expect(SUMMARY.validate({ total: { kcal: -1 } })).toMatch(/total.kcal/);
    expect(SUMMARY.validate({ total: { kcal: 100, protein: 5 }, goals: null })).toEqual({
      total: { kcal: 100, protein: 5, carbs: null, fat: null, fiber: null },
      goals: null,
    });
  });

  it('stores an estimate, marked, only for what the table lacks', async () => {
    const { db, ctx } = await setup();
    const r = await run(ctx, 'nutrition.log', {
      day: '2026-11-29',
      meal: 'jantar',
      items: [{ name: 'Pizza de muçarela', portion: '4 fatias', grams: 400, estimate: { kcal: 1080, protein: 44, carbs: 128, fat: 40, fiber: 6 } }],
    });
    expect(r.reply).toContain('Anotado em Jantar de domingo, 29 de nov');
    const [pizza] = await entriesBetween(db, '2026-11-29', '2026-11-29');
    expect([pizza.source, pizza.ref, pizza.time, pizza.nutrients.kcal]).toEqual(['estimate', null, '20:00', 1080]);
  });

  it('logs nothing when one item is wrong, and refuses the future', async () => {
    const { db, ctx } = await setup();
    const r = await run(ctx, 'nutrition.log', { items: [{ name: 'Arroz', ref: 'taco:3', grams: 100 }, { name: 'Feijão', ref: 'taco:561' }] });
    expect(r).toEqual({ ok: false, reply: expect.stringContaining('Nada foi anotado. Falta a quantidade em gramas de Feijão') });
    expect(await entriesBetween(db, '2026-12-01', '2026-12-01')).toEqual([]);
    expect((await run(ctx, 'nutrition.log', { day: '2026-12-02', items: [{ name: 'Arroz', ref: 'taco:3', grams: 100 }] })).ok).toBe(false);
  });

  it('corrects a quantity from the frozen basis ("foram 3 ovos")', async () => {
    const { db, ctx } = await setup();
    await run(ctx, 'nutrition.log', { meal: 'café', items: [{ name: 'Ovo cozido', ref: 'taco:488', grams: 100, portion: '2 ovos' }] });
    const [ovo] = await entriesBetween(db, '2026-12-01', '2026-12-01');
    const r = await run(ctx, 'nutrition.update_item', { id: ovo.id, grams: 150, portion: '3 ovos' });
    expect(r.ok).toBe(true);
    const [fixed] = await entriesBetween(db, '2026-12-01', '2026-12-01');
    expect([fixed.grams, fixed.portion, fixed.nutrients.kcal, fixed.meal]).toEqual([150, '3 ovos', 219, 'Café da manhã']);
  });

  it('repeats yesterday\'s breakfast with the same numbers', async () => {
    const { db, ctx } = await setup();
    await run(ctx, 'nutrition.log', { day: '2026-11-30', meal: 'café', items: [{ name: 'Pão francês', ref: 'taco:53', grams: 50 }] });
    const r = await run(ctx, 'nutrition.repeat', { fromDay: '2026-11-30', meal: 'café' });
    expect(r.reply).toContain('Repetido em Café da manhã: 150 kcal');
    const today = await entriesBetween(db, '2026-12-01', '2026-12-01');
    expect(today.map((e) => [e.name, e.meal, e.nutrients.kcal])).toEqual([['Pão francês', 'Café da manhã', 150]]);
  });

  it('only drafts a plan: nothing counts until the screen saves it', async () => {
    const { db, ctx } = await setup();
    const r = await run(ctx, 'nutrition.draft_plan', DRAFT);
    expect(r.reply).toContain('Salvar plano');
    expect(await planOn(db, '2026-12-01')).toBeNull();
    const draft = (await draftPlan(db))!;
    expect(draft.goals).toEqual({ kcal: 1860, protein: 130, carbs: 200, fat: 60, fiber: 25 });
    expect(Object.keys(tools).some((name) => /save|activate/.test(name))).toBe(false);
  });

  it('refuses two meals with the same name in a draft', async () => {
    const { ctx } = await setup();
    const r = await run(ctx, 'nutrition.draft_plan', { label: 'x', meals: [{ name: 'Lanche' }, { name: 'lanche' }] });
    expect(r.ok).toBe(false);
  });

  it('keeps each day with the goals it had when the plan changes', async () => {
    const { db, ctx } = await setup();
    await run(ctx, 'nutrition.draft_plan', DRAFT);
    await activatePlan(db, { draftId: (await draftPlan(db))!.id }, '2026-11-10', NOW);
    await activatePlan(db, { manual: { label: 'Metas à mão', goals: { kcal: 1700, protein: 140, carbs: null, fat: null, fiber: null }, meals: DEFAULT_MEALS, notes: [] } }, '2026-12-01', NOW);
    expect((await planOn(db, '2026-11-30'))!.goals.kcal).toBe(1860);
    expect((await planOn(db, '2026-12-01'))!.goals.kcal).toBe(1700);
    expect((await planOn(db, '2026-11-09'))).toBeNull();
  });

  it('answers "quanto falta" with the plan\'s goals and N meals in order', async () => {
    const { db, ctx } = await setup();
    await run(ctx, 'nutrition.draft_plan', DRAFT);
    await activatePlan(db, { draftId: (await draftPlan(db))!.id }, '2026-11-10', NOW);
    await run(ctx, 'nutrition.log', { meal: 'almoço', items: [{ name: 'Frango grelhado', ref: 'taco:410', grams: 120 }] });
    const r = await run(ctx, 'nutrition.day', {});
    expect(r.reply).toContain('faltam 91,6 g de proteína');
    expect(r.reply.indexOf('Café da manhã: nada anotado')).toBeLessThan(r.reply.indexOf('Almoço ('));
    expect(r.reply).toContain('Fora do plano: nada anotado');
    const card = surfaceText(r.surface!, NUTRITION_SPECS).split('\n');
    expect(card[1]).toMatch(/; metas: 1860 kcal · P 130 · C 200 · G 60 · Fibra mín\. 25\.$/);
    expect(card.slice(2)).toEqual(['Café da manhã: nada anotado', expect.stringMatching(/^Almoço: Frango grelhado \(\d+ kcal\)$/), 'Jantar: nada anotado', 'Fora do plano: nada anotado']);
  });

  it('finds foods for several items at once', async () => {
    const { ctx } = await setup();
    const r = await run(ctx, 'nutrition.find_foods', { queries: ['arroz branco', 'whey'] });
    expect(r.reply).toContain('taco:3 · Arroz, tipo 1, cozido · por 100 g: 128 kcal');
    expect(r.reply).toContain('whey:\n- nada na tabela: anote com estimate');
  });

  it('shows a label as a card and saves it only from the draft, with the serving', async () => {
    const { db, ctx } = await setup();
    const label = { name: 'Beef Whey Cacau', per: 'serving', servingName: 'scoop', servingGrams: 30, kcal: 118, protein: 24, carbs: 2.4, fat: 1.2, fiber: 0 };
    expect((await run(ctx, 'nutrition.preview_food', { ...label, kcal: 400 })).reply).toMatch(/não batem/);
    const shown = await run(ctx, 'nutrition.preview_food', label);
    expect(shown.reply).toContain('Cartão mostrado (rascunho 1): Beef Whey Cacau, por scoop: 118 kcal');
    expect(shown.reply).toContain('Nada foi salvo');
    expect(await run(ctx, 'nutrition.find_foods', { queries: ['beef whey'] })).toMatchObject({ reply: expect.not.stringContaining('user:') });
    expect(surfaceText(shown.surface!)).toBe(
      'Beef Whey Cacau\nPorção: 1 scoop · 30 g\nEnergia: 118 kcal\nProteína: 24 g\nCarboidrato: 2,4 g\nGordura: 1,2 g\nFibra: 0 g\n' +
        'Por scoop. Por 100 g: 393 kcal · P 80 · C 8 · G 4 · Fibra 0.\n[botão Guardar]\n[botão Corrigir]',
    );

    const saved = await run(ctx, 'nutrition.add_food', { draft: 1 });
    expect(saved.reply).toContain('Guardado: user:1 · Beef Whey Cacau · por 100 g: 393 kcal, P 80');
    expect(saved.reply).toContain('1 scoop = 30 g');
    expect((await run(ctx, 'nutrition.add_food', { draft: 1 })).ok).toBe(false);

    await run(ctx, 'nutrition.log', { meal: 'lanche', items: [{ name: 'Whey', ref: 'user:1', units: 2, portion: '2 scoops' }] });
    const [whey] = await entriesBetween(db, '2026-12-01', '2026-12-01');
    expect([whey.grams, whey.nutrients.kcal, whey.nutrients.protein]).toEqual([60, 236, 48]);
  });

  it('keeps the unit a label names when it has no grams', async () => {
    const { db, ctx } = await setup();
    await run(ctx, 'nutrition.preview_food', { name: 'Iogurte X', per: 'serving', servingName: 'pote', kcal: 95, protein: 6 });
    await run(ctx, 'nutrition.add_food', { draft: 1 });
    const [yogurt] = await listOwnFoods(db);
    expect([yogurt.basis, yogurt.unitName, yogurt.serving]).toEqual(['unit', 'pote', null]);
    await run(ctx, 'nutrition.edit_food', { id: 1, name: 'Iogurte natural' });
    expect((await listOwnFoods(db))[0].unitName).toBe('pote');
  });

  it('renames a food, changes its serving and deletes it, keeping what was logged', async () => {
    const { db, ctx } = await setup();
    await run(ctx, 'nutrition.preview_food', { name: 'Granola X', per: '100g', kcal: 410, protein: 10, carbs: 64, fat: 12, fiber: 7 });
    await run(ctx, 'nutrition.add_food', { draft: 1 });
    await run(ctx, 'nutrition.log', { items: [{ name: 'Granola', ref: 'user:1', grams: 40 }] });
    const edited = await run(ctx, 'nutrition.edit_food', { id: 'user:1', name: 'Granola da casa', servingName: 'colher', servingGrams: 15 });
    expect(edited.reply).toBe('Alterado: user:1 · Granola da casa · por 100 g: 410 kcal, P 10, C 64, G 12, Fibra 7 · 1 colher = 15 g.');
    expect((await run(ctx, 'nutrition.delete_food', { id: 1 })).ok).toBe(true);
    expect((await run(ctx, 'nutrition.find_foods', { queries: ['granola'] })).reply).not.toContain('user:1');
    expect((await entriesBetween(db, '2026-12-01', '2026-12-01'))[0].nutrients.kcal).toBe(164);
  });
});
