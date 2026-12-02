import { buildSurface } from '@/core/a2ui/validate';
import type { Component, Surface } from '@/core/a2ui/types';
import type { Tool, ToolResult } from '@/core/plugin';
import { formatAmount } from './components/format';
import { describeFood, nutrientsOf } from './foods';
import { amount, describe, implausiblePer100g, MAX_GOAL, MAX_PER_100G, scale } from './nutrients';
import { deleteFoodDraft, deleteOwnFood, editOwnFood, foodDraft, saveFoodDraft, saveOwnFood, type OwnFoodInput } from './store';
import { NUTRIENTS, type FoodOrigin, type Nutrients, type Serving } from './types';

const MAX_SERVING_GRAMS = 2000;
const fail = (reply: string): ToolResult => ({ ok: false, reply });
const text = (v: unknown, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
const idOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : typeof v === 'string' && /^(user:)?\d+$/.test(v) ? Number(v.replace('user:', '')) : null);

const ROWS: [keyof Nutrients, string, string][] = [
  ['kcal', 'Energia', 'kcal'],
  ['protein', 'Proteína', 'g'],
  ['carbs', 'Carboidrato', 'g'],
  ['fat', 'Gordura', 'g'],
  ['fiber', 'Fibra', 'g'],
];

type Read = { food: OwnFoodInput; shown: Nutrients; per: string };

/**
 * The label as read, turned into a food: per 100 g when the serving has
 * grams, else per unit. [shown] keeps the values as the label prints them,
 * for the person to compare.
 */
function readLabel(p: Record<string, unknown>): Read | string {
  const name = text(p.name);
  if (!name) return 'Falta o nome do produto.';
  const per = p.per === '100g' || p.per === 'unit' ? p.per : 'serving';
  const servingGrams = amount(p.servingGrams, MAX_SERVING_GRAMS);
  const servingName = text(p.servingName, 30);
  const origin: FoodOrigin = p.origin === 'recipe' || p.origin === 'estimate' ? p.origin : 'label';
  const shown = nutrientsOf(p, per === '100g' ? MAX_PER_100G : MAX_GOAL);
  if (shown.kcal === null) return 'Faltam as calorias.';
  const serving: Serving | null = servingGrams ? { name: servingName ?? 'porção', grams: servingGrams } : null;
  if (per === 'unit' || (per === 'serving' && !servingGrams)) {
    const unitName = servingName ?? 'unidade';
    return { food: { name, basis: 'unit', unitGrams: servingGrams, nutrients: shown, serving, unitName, origin }, shown, per: `por ${unitName}` };
  }
  const per100 = per === '100g' ? shown : scale(shown, 100 / servingGrams!);
  const bad = implausiblePer100g(per100);
  if (bad) return `${bad} Confira os números com a pessoa ou peça outra foto.`;
  return { food: { name, basis: '100g', unitGrams: null, nutrients: per100, serving, origin }, shown, per: per === '100g' ? 'por 100 g' : `por ${serving!.name}` };
}

/** The card the person confirms: what was read, with Guardar and Corrigir. */
export function labelSurface(draftId: number, r: Read): Surface {
  const { food, shown } = r;
  const rows: Component[] = [];
  if (food.serving) rows.push({ id: 'porcao', component: 'KeyValue', label: 'Porção', value: `1 ${food.serving.name} · ${formatAmount(food.serving.grams)} g` });
  for (const [key, label, unit] of ROWS) {
    const v = shown[key];
    if (v !== null) rows.push({ id: key, component: 'KeyValue', label, value: `${formatAmount(v)} ${unit}` });
  }
  const note = food.basis === '100g' && r.per !== 'por 100 g' ? `${cap(r.per)}. Por 100 g: ${describe(scale(food.nutrients, 1))}.` : `${cap(r.per)}.`;
  return buildSurface(`alimento_${draftId}`, [
    { id: 'root', component: 'Column', children: ['card', 'save', 'fix'] },
    { id: 'card', component: 'Card', child: 'body' },
    { id: 'body', component: 'Column', children: ['title', ...rows.map((c) => c.id), 'note'] },
    { id: 'title', component: 'Text', text: food.name, variant: 'title' },
    ...rows,
    { id: 'note', component: 'Text', text: note, variant: 'caption' },
    { id: 'save', component: 'Button', child: 'save_label', variant: 'primary', action: { event: { name: 'guardar_alimento', context: { draft: draftId } } } },
    { id: 'save_label', component: 'Text', text: 'Guardar' },
    { id: 'fix', component: 'Button', child: 'fix_label', action: { event: { name: 'corrigir_alimento', context: { draft: draftId } } } },
    { id: 'fix_label', component: 'Text', text: 'Corrigir' },
  ]);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The person's own foods (ADR 0016): read a label into a card, save it only after the tap, rename, change the serving, delete. */
export function foodTools(now: () => number): Tool<any>[] {
  const values = Object.fromEntries(NUTRIENTS.map((k) => [k, { type: 'number' as const }]));
  return [
    {
      name: 'nutrition.preview_food',
      label: 'Conferir alimento',
      description:
        'Mostra à pessoa um alimento lido de um rótulo (ou de uma receita) num cartão com Guardar e Corrigir, sem salvar. ' +
        'Valores como estão no rótulo: per "serving" (a porção, com servingName e servingGrams), "100g" ou "unit".',
      keepOutOfMemory: true,
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nome do produto, com a marca ou o sabor se ajudar.' },
          per: { type: 'string', enum: ['serving', '100g', 'unit'] },
          servingName: { type: 'string', description: 'Como o rótulo chama a porção: scoop, pote, fatia.' },
          servingGrams: { type: 'number', description: 'Gramas da porção.' },
          origin: { type: 'string', enum: ['label', 'recipe', 'estimate'] },
          ...values,
        },
        required: ['name', 'per', 'kcal'],
      },
      run: async (p, ctx) => {
        const r = readLabel(p);
        if (typeof r === 'string') return fail(r);
        const draft = await saveFoodDraft(ctx.db, r.food, now());
        return {
          ok: true,
          reply:
            `Cartão mostrado (rascunho ${draft}): ${r.food.name}, ${r.per}: ${describe(r.shown)}. Nada foi salvo. ` +
            `Quando a pessoa tocar em Guardar ou confirmar, chame nutrition__add_food com draft ${draft}.`,
          surface: labelSurface(draft, r),
        };
      },
    },
    {
      name: 'nutrition.add_food',
      label: 'Salvar alimento',
      description: 'Salva o alimento de um cartão de nutrition__preview_food, só depois que a pessoa tocar em Guardar ou confirmar. Os números vêm do rascunho.',
      keepOutOfMemory: true,
      parameters: { type: 'object', properties: { draft: { type: 'number', description: 'O número do rascunho.' } }, required: ['draft'] },
      run: async (p, ctx) => {
        const id = idOf(p.draft);
        const food = id ? await foodDraft(ctx.db, id) : null;
        if (!id || !food) return fail('Esse rascunho não existe mais. Mostre o cartão de novo com nutrition__preview_food.');
        const saved = await saveOwnFood(ctx.db, food, now());
        await deleteFoodDraft(ctx.db, id);
        ctx.notifyChanged();
        return { ok: true, reply: `Guardado: ${describeFood(saved)}.` };
      },
    },
    {
      name: 'nutrition.edit_food',
      label: 'Alterar alimento',
      description: 'Muda o nome ou a porção de um alimento da pessoa (id de user:N). Os números só mudam com um rótulo novo.',
      keepOutOfMemory: true,
      parameters: {
        type: 'object',
        properties: { id: { type: 'number' }, name: { type: 'string' }, servingName: { type: 'string' }, servingGrams: { type: 'number' } },
        required: ['id'],
      },
      run: async (p, ctx) => {
        const id = idOf(p.id);
        if (!id) return fail('Falta o id (o N de user:N).');
        const grams = amount(p.servingGrams, MAX_SERVING_GRAMS);
        const servingName = text(p.servingName, 30);
        const serving = grams ? { serving: { name: servingName ?? 'porção', grams } } : {};
        const r = await editOwnFood(ctx.db, id, { ...(text(p.name) ? { name: text(p.name)! } : {}), ...serving });
        if (typeof r === 'string') return fail(r);
        ctx.notifyChanged();
        return { ok: true, reply: `Alterado: ${describeFood(r)}.` };
      },
    },
    {
      name: 'nutrition.delete_food',
      label: 'Apagar alimento',
      description: 'Apaga um alimento da pessoa (id de user:N), só quando ela pedir. O que já foi anotado com ele fica.',
      keepOutOfMemory: true,
      parameters: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
      run: async (p, ctx) => {
        const id = idOf(p.id);
        if (!id || !(await deleteOwnFood(ctx.db, id))) return fail('Esse alimento não existe.');
        ctx.notifyChanged();
        return { ok: true, reply: 'Apagado. O que já foi anotado com ele continua no dia.' };
      },
    },
  ];
}
