import { TACO, type TacoRow, type TacoValue } from './data/taco';
import { EMPTY } from './nutrients';
import type { Food, Nutrient, Nutrients } from './types';

const ACCENTS: Record<string, string> = { á: 'a', à: 'a', â: 'a', ã: 'a', ä: 'a', é: 'e', ê: 'e', è: 'e', í: 'i', î: 'i', ó: 'o', ô: 'o', õ: 'o', ö: 'o', ú: 'u', ü: 'u', ç: 'c', ñ: 'n' };

/** Lower case without accents, by a table: `String.normalize` needs ICU data Hermes may lack. */
export function fold(value: string): string {
  return value.toLowerCase().replace(/[áàâãäéêèíîóôõöúüçñ]/g, (c) => ACCENTS[c] ?? c).trim();
}

/** Words that carry no food: articles, quantities said in passing. */
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'no', 'na', 'em', 'meu', 'minha', 'pouco', 'pouca']);

const PLURALS: Record<string, string> = { paes: 'pao', feijoes: 'feijao', macas: 'maca', mamoes: 'mamao', limoes: 'limao' };

/** Words of a name or a query, folded, singular ("ovos" → "ovo"), without filler words. */
const words = (value: string) =>
  fold(value)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => PLURALS[w] ?? (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

const value = (v: TacoValue): number | null => (v === 'tr' ? 0 : v);

/** A TACO row as a food: per 100 g of edible part. Trace values count as zero and are listed in `trace`. */
export function tacoFood(row: TacoRow): Food {
  const [id, name, , kcal, protein, fat, carbs, fiber] = row;
  const raw: Record<Nutrient, TacoValue> = { kcal, protein, carbs, fat, fiber };
  const nutrients = { ...EMPTY };
  const trace: Nutrient[] = [];
  for (const k of Object.keys(raw) as Nutrient[]) {
    nutrients[k] = value(raw[k]);
    if (raw[k] === 'tr') trace.push(k);
  }
  return { ref: `taco:${id}`, name, source: 'taco', basis: '100g', unitGrams: null, nutrients, trace };
}

const BY_ID = new Map(TACO.map((r) => [r[0], r]));
const BY_NAME = new Map(TACO.map((r) => [r[1], r]));

/** The TACO food with id [id], or null. */
export function tacoById(id: number): Food | null {
  const row = BY_ID.get(id);
  return row ? tacoFood(row) : null;
}

/**
 * How people say a food → the TACO name it usually means. The table names
 * foods by kind and preparation ("Arroz, tipo 1, cozido"); nobody says that.
 * Ours, kept small: cooked forms by default, since meals are eaten cooked.
 */
export const ALIASES: Record<string, string> = {
  arroz: 'Arroz, tipo 1, cozido',
  'arroz branco': 'Arroz, tipo 1, cozido',
  feijao: 'Feijão, carioca, cozido',
  'feijao carioca': 'Feijão, carioca, cozido',
  'feijao preto': 'Feijão, preto, cozido',
  frango: 'Frango, peito, sem pele, grelhado',
  'frango grelhado': 'Frango, peito, sem pele, grelhado',
  'peito de frango': 'Frango, peito, sem pele, grelhado',
  'frango cozido': 'Frango, peito, sem pele, cozido',
  ovo: 'Ovo, de galinha, inteiro, cozido/10minutos',
  'ovo cozido': 'Ovo, de galinha, inteiro, cozido/10minutos',
  'ovo frito': 'Ovo, de galinha, inteiro, frito',
  'pao frances': 'Pão, trigo, francês',
  pao: 'Pão, trigo, francês',
  'pao integral': 'Pão, trigo, forma, integral',
  macaxeira: 'Mandioca, cozida',
  aipim: 'Mandioca, cozida',
  mandioca: 'Mandioca, cozida',
  'batata doce': 'Batata, doce, cozida',
  batata: 'Batata, inglesa, cozida',
  banana: 'Banana, prata, crua',
  maca: 'Maçã, Fuji, com casca, crua',
  mamao: 'Mamão, Papaia, cru',
  laranja: 'Laranja, pêra, crua',
  cafe: 'Café, infusão 10%',
  leite: 'Leite, de vaca, integral',
  iogurte: 'Iogurte, natural',
  'iogurte natural': 'Iogurte, natural',
  'queijo minas': 'Queijo, minas, frescal',
  queijo: 'Queijo, minas, frescal',
  azeite: 'Azeite, de oliva, extra virgem',
  manteiga: 'Manteiga, com sal',
  aveia: 'Aveia, flocos, crua',
  tapioca: 'Tapioca, com manteiga',
  cuscuz: 'Cuscuz, de milho, cozido com sal',
  'carne moida': 'Carne, bovina, acém, moído, cozido',
  patinho: 'Carne, bovina, patinho, sem gordura, grelhado',
  alface: 'Alface, crespa, crua',
  tomate: 'Tomate, com semente, cru',
  cenoura: 'Cenoura, cozida',
  brocolis: 'Brócolis, cozido',
  salmao: 'Salmão, sem pele, fresco, grelhado',
  acucar: 'Açúcar, refinado',
  mel: 'Mel, de abelha',
  chocolate: 'Chocolate, ao leite',
  'refrigerante de cola': 'Refrigerante, tipo cola',
  refrigerante: 'Refrigerante, tipo cola',
  refri: 'Refrigerante, tipo cola',
  abacate: 'Abacate, cru',
  hamburguer: 'Hambúrguer, bovino, grelhado',
};

/** Preparation words: when the person says none, cooked and grilled forms come before raw ones. */
const COOKED = /\b(cozid|grelhad|assad|refogad)/;
const RAW = /\b(cru|crua)\b|\bpo\b|desidratad|farinha/;

/** Exact alias for [query] (the whole thing, folded), or null. */
function aliasFor(query: string): Food | null {
  const name = ALIASES[words(query).join(' ')];
  const row = name ? BY_NAME.get(name) : undefined;
  return row ? tacoFood(row) : null;
}

/**
 * Up to [limit] foods for what the person said, best first: the alias when
 * the whole phrase is one, then every food whose name has all the words
 * (by prefix, so "ovos" finds "Ovo"), cooked before raw unless a state was
 * said, generic (short) names before specific ones. [own] foods come first.
 */
export function searchFoods(query: string, own: Food[] = [], limit = 5): Food[] {
  const q = words(query);
  if (q.length === 0) return [];
  const said = fold(query);
  const statedState = COOKED.test(said) || RAW.test(said) || /frit/.test(said);
  const matches = (name: string) => {
    const w = words(name);
    return q.every((t) => w.some((x) => x.startsWith(t) || (t.startsWith(x) && x.length >= 4)));
  };
  const score = (name: string) => {
    const f = fold(name);
    let s = name.length;
    if (!statedState && COOKED.test(f)) s -= 30;
    if (!statedState && RAW.test(f)) s += 30;
    if (words(name)[0]?.startsWith(q[0])) s -= 20;
    return s;
  };
  const mine = own.filter((f) => matches(f.name));
  const alias = aliasFor(query);
  const table = TACO.filter((r) => matches(r[1]))
    .sort((a, b) => score(a[1]) - score(b[1]))
    .map(tacoFood);
  const out: Food[] = [];
  for (const f of [...mine, ...(alias ? [alias] : []), ...table]) {
    if (out.length >= limit) break;
    if (!out.some((o) => o.ref === f.ref)) out.push(f);
  }
  return out;
}

/** "taco:3 · Arroz, tipo 1, cozido · por 100 g: 128 kcal, P 2,5, C 28,1, G 0,2, Fibra 1,6". */
export function describeFood(f: Food): string {
  const n = f.nutrients;
  const v = (x: number | null) => (x === null ? '?' : String(x).replace('.', ','));
  const per = f.basis === '100g' ? 'por 100 g' : `por unidade${f.unitGrams ? ` (${f.unitGrams} g)` : ''}`;
  const serving = f.serving ? ` · 1 ${f.serving.name} = ${v(f.serving.grams)} g` : '';
  return `${f.ref} · ${f.name} · ${per}: ${v(n.kcal)} kcal, P ${v(n.protein)}, C ${v(n.carbs)}, G ${v(n.fat)}, Fibra ${v(n.fiber)}${serving}`;
}

/** Per 100 g values, as a fresh object (for estimates and labels). */
export function nutrientsOf(input: Partial<Record<Nutrient, unknown>>, max: Nutrients): Nutrients {
  const out = { ...EMPTY };
  for (const k of Object.keys(out) as Nutrient[]) {
    const v = input[k];
    out[k] = typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max[k]! ? v : null;
  }
  return out;
}
