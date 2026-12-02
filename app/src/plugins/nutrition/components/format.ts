import { scale } from '../nutrients';
import type { Food } from '../types';

/** "1.860", "12,5": pt-BR numbers without Intl (Hermes may lack the locale). */
export function formatAmount(value: number): string {
  const rounded = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  const [int, dec] = String(Math.abs(rounded)).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${rounded < 0 ? '−' : ''}${grouped}${dec ? `,${dec}` : ''}`;
}

const ORIGIN = { label: 'do rótulo', recipe: 'receita', estimate: 'estimado' } as const;

/** "1 scoop · 30 g · do rótulo" and "118" "por scoop": a food by its serving when it has one. */
export function foodLine(f: Food): { detail: string; kcal: string; per: string } {
  const origin = f.origin ? ORIGIN[f.origin] : null;
  const serving = f.serving;
  const kcalOf = (factor: number) => (f.nutrients.kcal === null ? '—' : formatAmount(scale(f.nutrients, factor).kcal ?? 0));
  if (serving && f.basis === '100g') {
    return { detail: [`1 ${serving.name} · ${formatAmount(serving.grams)} g`, origin].filter(Boolean).join(' · '), kcal: kcalOf(serving.grams / 100), per: `por ${serving.name}` };
  }
  if (f.basis === 'unit') {
    const name = serving?.name ?? f.unitName ?? 'unidade';
    const grams = f.unitGrams ?? serving?.grams;
    return { detail: [`1 ${name}${grams ? ` · ${formatAmount(grams)} g` : ''}`, origin].filter(Boolean).join(' · '), kcal: kcalOf(1), per: `por ${name}` };
  }
  return { detail: ['por 100 g', origin].filter(Boolean).join(' · '), kcal: kcalOf(1), per: 'por 100 g' };
}
