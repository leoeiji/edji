import { NUTRIENTS, type Nutrient, type Nutrients } from './types';

export const EMPTY: Nutrients = { kcal: null, protein: null, carbs: null, fat: null, fiber: null };
export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** kcal whole, grams to one decimal: what is stored and shown. */
export function tidy(n: Nutrients): Nutrients {
  const out = { ...n };
  for (const k of NUTRIENTS) {
    const v = n[k];
    out[k] = v === null || !Number.isFinite(v) ? null : round(v, k === 'kcal' ? 0 : 1);
  }
  return out;
}

/** [per] scaled by [factor] (grams / 100, or units). Unknown stays unknown. */
export function scale(per: Nutrients, factor: number): Nutrients {
  const out = { ...EMPTY };
  for (const k of NUTRIENTS) out[k] = per[k] === null ? null : per[k]! * factor;
  return tidy(out);
}

/**
 * Totals of [items]. A nutrient unknown in some items sums the known ones and
 * is listed in `partial`, so a screen can say "pelo menos" instead of
 * pretending the unknown was zero. Unknown in every item stays null.
 */
export function sum(items: Nutrients[]): { total: Nutrients; partial: Nutrient[] } {
  const total = { ...EMPTY };
  const partial: Nutrient[] = [];
  for (const k of NUTRIENTS) {
    const known = items.map((i) => i[k]).filter((v): v is number => v !== null);
    total[k] = items.length === 0 ? 0 : known.length ? known.reduce((a, b) => a + b, 0) : null;
    if (known.length && known.length < items.length) partial.push(k);
  }
  return { total: tidy(total), partial };
}

/** A nutrient from the model or a form: a finite number from 0 up to [max], or null. */
export function amount(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

/** Upper bounds that catch a mistyped number (kcal per 100 g can't pass 900: pure fat). */
export const MAX_PER_100G: Nutrients = { kcal: 900, protein: 100, carbs: 100, fat: 100, fiber: 100 };
export const MAX_GOAL: Nutrients = { kcal: 10000, protein: 600, carbs: 1500, fat: 500, fiber: 150 };

/**
 * Whether per-100 g values hold together: macros can't weigh more than 100 g,
 * and the kcal must be near 4·protein + 4·carbs + 9·fat (alcohol and fiber
 * make room for a wide margin). A reason, or null when they fit.
 */
export function implausiblePer100g(n: Nutrients): string | null {
  const { kcal, protein, carbs, fat } = n;
  if ((protein ?? 0) + (carbs ?? 0) + (fat ?? 0) > 100.5) return 'Os macros passam de 100 g em 100 g de alimento.';
  if (kcal !== null && protein !== null && carbs !== null && fat !== null) {
    const expected = 4 * protein + 4 * carbs + 9 * fat;
    if (Math.abs(kcal - expected) > Math.max(40, expected * 0.35)) return `As calorias (${kcal}) não batem com os macros (perto de ${Math.round(expected)}).`;
  }
  return null;
}

/** "402 kcal · P 22 · C 38 · G 18 · Fibra 3". Unknown parts are left out. */
export function describe(n: Nutrients): string {
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(v).replace('.', ','));
  const parts: string[] = [];
  if (n.kcal !== null) parts.push(`${fmt(n.kcal)} kcal`);
  if (n.protein !== null) parts.push(`P ${fmt(n.protein)}`);
  if (n.carbs !== null) parts.push(`C ${fmt(n.carbs)}`);
  if (n.fat !== null) parts.push(`G ${fmt(n.fat)}`);
  if (n.fiber !== null) parts.push(`Fibra ${fmt(n.fiber)}`);
  return parts.join(' · ') || 'sem valores';
}
