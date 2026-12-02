import { clock, dayKey, parseDayKey, shortDay } from '@/core/dates';
import type { PluginContext, Tool, ToolResult } from '@/core/plugin';
import { describeFood, nutrientsOf, searchFoods, tacoById } from './foods';
import { hhmm, minutesOf, resolveMeal } from './meals';
import { amount, describe, implausiblePer100g, MAX_GOAL, MAX_PER_100G, scale } from './nutrients';
import { dayView, remaining } from './stats';
import {
  deleteEntry,
  entriesBetween,
  entryById,
  insertEntry,
  listOwnFoods,
  mealsOn,
  ownFood,
  planOn,
  saveDraft,
  saveOwnFood,
  updateEntry,
  type NewEntry,
} from './store';
import type { Entry, Food, Nutrients, PlanMeal } from './types';

const MAX_ITEMS = 12;
const MAX_QUERIES = 8;
const MAX_GRAMS = 5000;
const MAX_UNITS = 50;
const MAX_NAME = 80;

const fail = (reply: string): ToolResult => ({ ok: false, reply });
const text = (v: unknown, max = MAX_NAME) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);

/** The day a tool talks about: YYYY-MM-DD, today when absent; null when malformed or in the future. */
function dayParam(v: unknown, now: number): string | null {
  const today = dayKey(now);
  if (v === undefined || v === null || v === '') return today;
  if (!parseDayKey(v)) return null;
  const d = (v as string).trim();
  return d > today ? null : d;
}

/** "Arroz branco 100 g (4 colheres)*": what was logged, * when the quantity was assumed. */
export function describeEntry(e: Entry): string {
  const qty = [e.grams !== null ? `${String(e.grams).replace('.', ',')} g` : null, e.portion].filter(Boolean).join(', ');
  const mark = e.assumed ? '*' : e.source === 'estimate' ? '~' : '';
  return `#${e.id} ${e.name}${qty ? ` ${qty}` : ''}${mark}: ${describe(e.nutrients)}`;
}

type LogItem = { name?: unknown; ref?: unknown; grams?: unknown; units?: unknown; portion?: unknown; assumed?: unknown; estimate?: unknown };

/** The food a ref points to, from the table or the person's foods. */
async function foodFor(ctx: PluginContext, ref: string): Promise<Food | null> {
  const [kind, raw] = ref.split(':');
  const id = Number(raw);
  if (!Number.isInteger(id)) return null;
  if (kind === 'taco') return tacoById(id);
  if (kind === 'user') return ownFood(ctx.db, id);
  return null;
}

/**
 * One item of `nutrition.log` as an entry, or why not. The numbers always
 * come from the app: a ref is scaled by grams (or units); without a ref the
 * model's estimate for the whole portion is stored, marked as estimated.
 */
async function itemToEntry(ctx: PluginContext, raw: LogItem, base: Pick<NewEntry, 'day' | 'meal' | 'time'>): Promise<NewEntry | string> {
  const said = text(raw.name);
  const portion = text(raw.portion, 40);
  const assumed = raw.assumed === true;
  const grams = amount(raw.grams, MAX_GRAMS);
  const units = amount(raw.units, MAX_UNITS);
  const ref = text(raw.ref, 20);
  if (ref) {
    const food = await foodFor(ctx, ref);
    if (!food) return `Não conheço ${ref}. Use um ref que nutrition__find_foods devolveu.`;
    let factor: number | null = null;
    let g: number | null = grams;
    if (food.basis === '100g') {
      if (grams === null) return `Falta a quantidade em gramas de ${said ?? food.name}. Se não foi dita, suponha uma porção comum e marque assumed.`;
      factor = grams / 100;
    } else if (units !== null) {
      factor = units;
      g = food.unitGrams ? food.unitGrams * units : grams;
    } else if (grams !== null && food.unitGrams) {
      factor = grams / food.unitGrams;
    } else return `Falta quantas unidades de ${said ?? food.name}.`;
    if (factor <= 0) return `Quantidade inválida para ${said ?? food.name}.`;
    return {
      ...base,
      name: said ?? food.name,
      ref: food.ref,
      source: food.source,
      grams: g === null ? null : Math.round(g),
      portion,
      assumed,
      nutrients: scale(food.nutrients, factor),
      basis: { per: food.basis, nutrients: food.nutrients },
    };
  }
  if (!said) return 'Falta o nome do item.';
  const est = raw.estimate && typeof raw.estimate === 'object' ? (raw.estimate as Record<string, unknown>) : null;
  if (!est) return `${said}: sem ref, mande estimate com os valores da porção inteira.`;
  const nutrients = nutrientsOf(est, MAX_GOAL);
  if (nutrients.kcal === null) return `${said}: a estimativa precisa de kcal.`;
  const basis: Entry['basis'] = grams ? { per: '100g', nutrients: scale(nutrients, 100 / grams) } : null;
  return { ...base, name: said, ref: null, source: 'estimate', grams: grams === null ? null : Math.round(grams), portion, assumed, nutrients: scale(nutrients, 1), basis };
}

/** When something was eaten: the time said, now for today, else the plan's time for that meal. */
function timeFor(said: unknown, day: string, meal: string, meals: PlanMeal[], now: number): string {
  const t = minutesOf(typeof said === 'string' ? said : null);
  if (t !== null) return hhmm(t);
  if (day === dayKey(now)) return clock(now);
  return meals.find((m) => m.name === meal)?.time ?? '12:00';
}

/**
 * [e] with a new quantity, recomputed from its frozen basis, or why not.
 * Used by `nutrition.update_item` and the screen's correction sheet.
 */
export function correctQuantity(e: Entry, change: { grams?: number | null; units?: number | null }): Entry | string {
  const grams = amount(change.grams, MAX_GRAMS);
  const units = amount(change.units, MAX_UNITS);
  if (grams === null && units === null) return e;
  if (!e.basis) return 'Esse item foi estimado sem gramas: apague e anote de novo com a quantidade.';
  const factor = e.basis.per === '100g' ? (grams ?? 0) / 100 : (units ?? 0);
  if (!(factor > 0)) return e.basis.per === '100g' ? 'Mande grams.' : 'Mande units.';
  return { ...e, nutrients: scale(e.basis.nutrients, factor), grams: grams !== null ? Math.round(grams) : e.grams, assumed: false };
}

const goalsLine = (goals: Nutrients | null) => (goals ? `Metas: ${describe(goals).replace('Fibra', 'Fibra mín.')}.` : 'Sem plano: sem metas.');

/**
 * Tools of the `nutrition` plugin. All of them keep their turn out of the
 * memory (`keepOutOfMemory`): what the person eats and their plan never
 * become memories. None saves a plan: `nutrition.draft_plan` only stores a
 * draft, and the screen's "Salvar plano" is the only way it counts. None is a
 * routine action.
 */
export function nutritionTools(now: () => number = Date.now): Tool<any>[] {
  const tools: Tool<Record<string, unknown>>[] = [
    {
      name: 'nutrition.find_foods',
      label: 'Buscar alimentos',
      description:
        'Busca alimentos na tabela TACO e nos alimentos da pessoa, para anotar. Um termo por alimento, como a pessoa falou ("arroz", "ovo mexido"). ' +
        'Devolve até 5 candidatos por termo, com ref e valores por 100 g (ou por unidade). Escolha o ref mais próximo; se nenhum servir, anote com estimate.',
      parameters: {
        type: 'object',
        properties: { queries: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_QUERIES, description: 'Um termo por alimento' } },
        required: ['queries'],
      },
      run: async (p, ctx) => {
        const queries = Array.isArray(p.queries) ? p.queries.map((q) => text(q)).filter((q): q is string => !!q).slice(0, MAX_QUERIES) : [];
        if (!queries.length) return fail('Mande pelo menos um termo.');
        const own = await listOwnFoods(ctx.db);
        const blocks = queries.map((q) => {
          const found = searchFoods(q, own);
          return `${q}:\n${found.length ? found.map((f) => `- ${describeFood(f)}`).join('\n') : '- nada na tabela: anote com estimate'}`;
        });
        return { ok: true, reply: blocks.join('\n') };
      },
    },
    {
      name: 'nutrition.log',
      label: 'Anotar refeição',
      description:
        'Anota o que a pessoa comeu numa refeição. Cada item com ref (de nutrition__find_foods) e gramas (ou units para alimentos por unidade); ' +
        'o app faz a conta. Sem ref (alimento fora da tabela), mande estimate com kcal, protein, carbs, fat e fiber da porção inteira. ' +
        'Quantidade não dita: suponha uma porção comum, mande assumed true e portion como a pessoa diria ("4 colheres"). ' +
        'meal como a pessoa disse ("almoço", "lanche"); o app acha a refeição do plano. Nunca invente valores com ref: o app calcula.',
      parameters: {
        type: 'object',
        properties: {
          day: { type: 'string', description: 'Opcional: AAAA-MM-DD; padrão hoje. Nunca no futuro.' },
          meal: { type: 'string', description: 'Opcional: refeição como a pessoa disse; sem ela, vale o horário' },
          time: { type: 'string', description: 'Opcional: HH:MM em que comeu' },
          items: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_ITEMS,
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'Como a pessoa falou, curto ("Arroz branco")' },
                ref: { type: 'string', description: 'taco:N ou user:N, de nutrition__find_foods' },
                grams: { type: 'number', description: 'Gramas da porção' },
                units: { type: 'number', description: 'Unidades, para alimentos por unidade' },
                portion: { type: 'string', description: 'Como foi dita ou suposta: "4 colheres", "1 concha"' },
                assumed: { type: 'boolean', description: 'true quando a quantidade não foi dita' },
                estimate: {
                  type: 'object',
                  description: 'Só sem ref: valores da porção inteira',
                  properties: {
                    kcal: { type: 'number' },
                    protein: { type: 'number' },
                    carbs: { type: 'number' },
                    fat: { type: 'number' },
                    fiber: { type: 'number' },
                  },
                },
              },
              required: ['name'],
            },
          },
        },
        required: ['items'],
      },
      run: async (p, ctx) => {
        const n = now();
        const day = dayParam(p.day, n);
        if (!day) return fail('Dia inválido. Use AAAA-MM-DD, hoje ou antes.');
        const items = Array.isArray(p.items) ? (p.items as LogItem[]).slice(0, MAX_ITEMS) : [];
        if (!items.length) return fail('Mande pelo menos um item.');
        const meals = await mealsOn(ctx.db, day);
        const saidTime = typeof p.time === 'string' ? p.time : day === dayKey(n) && !p.meal ? clock(n) : null;
        const meal = resolveMeal(text(p.meal), saidTime, meals);
        const base = { day, meal, time: timeFor(p.time, day, meal, meals, n) };
        const ready: NewEntry[] = [];
        for (const raw of items) {
          const e = await itemToEntry(ctx, raw ?? {}, base);
          if (typeof e === 'string') return fail(`Nada foi anotado. ${e}`);
          ready.push(e);
        }
        const saved: Entry[] = [];
        for (const e of ready) saved.push(await insertEntry(ctx.db, e, n));
        ctx.notifyChanged();
        const total = describe(scale(sumOf(saved), 1));
        const assumed = saved.filter((e) => e.assumed).map((e) => `${e.name} ${e.portion ?? `${e.grams} g`}`);
        const when = day === dayKey(n) ? '' : ` de ${shortDay(day).toLowerCase()}`;
        return {
          ok: true,
          reply: [
            `Anotado em ${meal}${when}: ${total}.`,
            ...saved.map(describeEntry),
            assumed.length ? `Porção suposta: ${assumed.join(', ')}. Pergunte as quantidades, numa pergunta só.` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        };
      },
    },
    {
      name: 'nutrition.update_item',
      label: 'Corrigir item',
      description: 'Corrige um item anotado (#id): quantidade, porção, refeição ou dia. O app refaz a conta. Use quando a pessoa corrigir ("foram 3 ovos").',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          grams: { type: 'number' },
          units: { type: 'number', description: 'Para itens por unidade' },
          portion: { type: 'string' },
          meal: { type: 'string', description: 'Mover para outra refeição' },
        },
        required: ['id'],
      },
      run: async (p, ctx) => {
        const e = typeof p.id === 'number' ? await entryById(ctx.db, p.id) : null;
        if (!e) return fail('Não achei esse item.');
        const corrected = correctQuantity(e, { grams: p.grams as number, units: p.units as number });
        if (typeof corrected === 'string') return fail(corrected);
        const next: Entry = { ...corrected };
        const portion = text(p.portion, 40);
        if (portion) next.portion = portion;
        if (text(p.meal)) next.meal = resolveMeal(text(p.meal), e.time, await mealsOn(ctx.db, e.day));
        await updateEntry(ctx.db, next);
        ctx.notifyChanged();
        return { ok: true, reply: `Corrigido em ${next.meal}: ${describeEntry(next)}.` };
      },
    },
    {
      name: 'nutrition.delete_item',
      label: 'Apagar item',
      description: 'Apaga um item anotado (#id), quando a pessoa pede ou quando foi anotado por engano.',
      parameters: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
      run: async (p, ctx) => {
        if (typeof p.id !== 'number' || !(await deleteEntry(ctx.db, p.id))) return fail('Não achei esse item.');
        ctx.notifyChanged();
        return { ok: true, reply: 'Apagado.' };
      },
    },
    {
      name: 'nutrition.day',
      label: 'Ver o dia',
      description: 'O que foi anotado num dia, por refeição, com os itens (#id), o total, as metas do plano e quanto falta. Use para "quanto falta" e antes de corrigir.',
      parameters: { type: 'object', properties: { day: { type: 'string', description: 'Opcional: AAAA-MM-DD; padrão hoje' } } },
      run: async (p, ctx) => {
        const day = dayParam(p.day, now());
        if (!day) return fail('Dia inválido.');
        const [entries, meals, plan] = await Promise.all([entriesBetween(ctx.db, day, day), mealsOn(ctx.db, day), planOn(ctx.db, day)]);
        const v = dayView(day, entries, meals, plan?.goals ?? null);
        const lines = v.rows.map((r) =>
          r.entries.length ? `${r.meal} (${r.time}): ${describe(r.total)}\n${r.entries.map((e) => `  ${describeEntry(e)}`).join('\n')}` : `${r.meal}: nada anotado`,
        );
        return {
          ok: true,
          reply: [`${shortDay(day)}. Total: ${describe(v.total)}.`, goalsLine(v.goals), remaining(v.total, v.goals), ...lines].join('\n'),
        };
      },
    },
    {
      name: 'nutrition.repeat',
      label: 'Repetir refeição',
      description: 'Repete uma refeição de outro dia ("o mesmo café de ontem"): copia os itens com os mesmos valores.',
      parameters: {
        type: 'object',
        properties: {
          fromDay: { type: 'string', description: 'AAAA-MM-DD do dia copiado' },
          meal: { type: 'string', description: 'Refeição copiada, como a pessoa disse' },
          toDay: { type: 'string', description: 'Opcional: AAAA-MM-DD; padrão hoje' },
          toMeal: { type: 'string', description: 'Opcional: refeição de destino; padrão a mesma' },
        },
        required: ['fromDay', 'meal'],
      },
      run: async (p, ctx) => {
        const n = now();
        const from = dayParam(p.fromDay, n);
        const to = dayParam(p.toDay, n);
        if (!from || !to) return fail('Dia inválido.');
        const fromMeal = resolveMeal(text(p.meal), null, await mealsOn(ctx.db, from));
        const source = await entriesBetween(ctx.db, from, from);
        const items = source.filter((e) => e.meal === fromMeal);
        if (!items.length) return fail(`Nada anotado em ${fromMeal} de ${shortDay(from).toLowerCase()}.`);
        const meals = await mealsOn(ctx.db, to);
        const meal = resolveMeal(text(p.toMeal) ?? fromMeal, null, meals);
        const saved = await repeatEntries(ctx, items, to, meal, timeFor(null, to, meal, meals, n), n);
        return { ok: true, reply: `Repetido em ${meal}: ${describe(scale(sumOf(saved), 1))}.\n${saved.map(describeEntry).join('\n')}` };
      },
    },
    {
      name: 'nutrition.add_food',
      label: 'Salvar alimento',
      description:
        'Guarda um alimento da pessoa (rótulo, receita da casa) para os próximos registros, quando ela passa os valores. ' +
        'basis "100g" com valores por 100 g, ou "unit" com valores por unidade (e unitGrams se souber).',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          basis: { type: 'string', enum: ['100g', 'unit'] },
          unitGrams: { type: 'number' },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          carbs: { type: 'number' },
          fat: { type: 'number' },
          fiber: { type: 'number' },
        },
        required: ['name', 'basis', 'kcal'],
      },
      run: async (p, ctx) => {
        const name = text(p.name);
        if (!name) return fail('Falta o nome.');
        const basis = p.basis === 'unit' ? 'unit' : '100g';
        const nutrients = nutrientsOf(p, basis === '100g' ? MAX_PER_100G : MAX_GOAL);
        if (nutrients.kcal === null) return fail('Faltam as calorias.');
        if (basis === '100g') {
          const bad = implausiblePer100g(nutrients);
          if (bad) return fail(`${bad} Confira com a pessoa.`);
        }
        const food = await saveOwnFood(ctx.db, { name, basis, unitGrams: amount(p.unitGrams, MAX_GRAMS), nutrients }, now());
        return { ok: true, reply: `Guardado: ${describeFood(food)}.` };
      },
    },
    {
      name: 'nutrition.remind_if_missing',
      label: 'Lembrar de anotar',
      description:
        'Para rotinas de horário: avisa com uma notificação se a refeição de hoje ainda está vazia, e fica quieto se já foi anotada. ' +
        'Crie a rotina com gatilho de horário e a ação run_tool deste tool, com meal como a pessoa disse ("jantar").',
      routineAction: true,
      parameters: {
        type: 'object',
        properties: { meal: { type: 'string', description: 'Refeição como a pessoa disse ("jantar", "lanche da tarde")' } },
        required: ['meal'],
      },
      run: async (p, ctx) => {
        const day = dayKey(now());
        const said = text(p.meal, 40);
        if (!said) return fail('Falta a refeição.');
        const meals = await mealsOn(ctx.db, day);
        const meal = resolveMeal(said, null, meals);
        const logged = (await entriesBetween(ctx.db, day, day)).some((e) => e.meal === meal);
        if (logged) return { ok: true, reply: `${meal} já anotado hoje.` };
        return { ok: true, reply: `${meal} vazio.`, notify: `${meal === 'Fora do plano' ? said : meal} ainda está vazio hoje. Toque para contar o que comeu.` };
      },
    },
    {
      name: 'nutrition.plan',
      label: 'Ver plano',
      description: 'O plano em uso: metas, refeições com o que a nutri passou e os recados (trocas incluídas). Para trocas, ofereça só as escritas no plano.',
      parameters: { type: 'object', properties: {} },
      run: async (_p, ctx) => {
        const plan = await planOn(ctx.db, dayKey(now()));
        if (!plan) return { ok: true, reply: 'Nenhum plano em uso. A pessoa pode mandar o PDF da nutri ou escrever metas na aba Plano.' };
        const meals = plan.meals.map((m) => `${m.name}${m.time ? ` (${m.time})` : ''}: ${m.description ?? 'sem descrição'}`);
        return { ok: true, reply: [`${plan.label}. ${goalsLine(plan.goals)}`, ...meals, ...plan.notes.map((x) => `Recado: ${x}`)].join('\n') };
      },
    },
    {
      name: 'nutrition.draft_plan',
      label: 'Montar rascunho do plano',
      description:
        'Guarda o rascunho do plano lido do PDF da nutri: metas do dia, refeições (nome, horário, o que comer e kcal estimada) e recados, copiados do PDF. ' +
        'Não salva o plano: a pessoa confere e salva na aba Plano. Nunca invente meta que o PDF não traz; deixe de fora.',
      parameters: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'Ex.: "PDF de 10 de nov"' },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          carbs: { type: 'number' },
          fat: { type: 'number' },
          fiber: { type: 'number', description: 'Meta mínima de fibra, se o PDF trouxer' },
          meals: {
            type: 'array',
            maxItems: 10,
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                time: { type: 'string', description: 'HH:MM' },
                description: { type: 'string', description: 'O que comer, resumido do PDF' },
                kcal: { type: 'number', description: 'Sua estimativa da refeição; o PDF raramente traz' },
              },
              required: ['name'],
            },
          },
          notes: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Recados e trocas, copiados do PDF' },
        },
        required: ['label', 'meals'],
      },
      run: async (p, ctx) => {
        const label = text(p.label, 60) ?? 'PDF da nutri';
        const meals: PlanMeal[] = (Array.isArray(p.meals) ? (p.meals as Record<string, unknown>[]) : [])
          .slice(0, 10)
          .map((m) => ({
            name: text(m?.name, 40) ?? '',
            time: minutesOf(m?.time as string) === null ? null : hhmm(minutesOf(m.time as string)!),
            description: text(m?.description, 200),
            kcal: amount(m?.kcal, 3000),
          }))
          .filter((m) => m.name);
        const names = new Set(meals.map((m) => m.name.toLowerCase()));
        if (names.size !== meals.length) return fail('Duas refeições com o mesmo nome. Diferencie ("Lanche da manhã", "Lanche da tarde").');
        const notes = (Array.isArray(p.notes) ? p.notes : []).map((x) => text(x, 200)).filter((x): x is string => !!x).slice(0, 20);
        await saveDraft(ctx.db, { label, goals: nutrientsOf(p, MAX_GOAL), meals, notes }, now());
        ctx.notifyChanged();
        return { ok: true, reply: 'Rascunho guardado. Diga à pessoa para conferir na aba Plano da Nutrição e tocar em Salvar plano; por voz ou chat não dá para salvar.' };
      },
    },
  ];
  return tools.map((t) => ({ ...t, keepOutOfMemory: true }));
}

function sumOf(entries: Entry[]): Nutrients {
  const out: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
  for (const e of entries) for (const k of Object.keys(out) as (keyof Nutrients)[]) out[k] = e.nutrients[k] === null ? out[k] : (out[k] ?? 0) + e.nutrients[k]!;
  return out;
}

/** Copies [items] to [day]/[meal] with the same frozen numbers. Used by `nutrition.repeat` and the screen. */
export async function repeatEntries(ctx: PluginContext, items: Entry[], day: string, meal: string, time: string, at: number): Promise<Entry[]> {
  const saved: Entry[] = [];
  for (const e of items) {
    const { id: _id, createdAt: _c, ...rest } = e;
    saved.push(await insertEntry(ctx.db, { ...rest, day, meal, time }, at));
  }
  ctx.notifyChanged();
  return saved;
}

