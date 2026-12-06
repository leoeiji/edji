import type { ModelOption, ProviderId, ProviderModels } from '@/agent/providers';

export type ModelGroup = { provider: ProviderId; status: 'ok' | 'failed'; message: string | null; models: ModelOption[]; hidden: number };

/**
 * The picker's groups: one per provider, filtered by [query] (name or id,
 * any word order, no accents) and [only], each cut at [max] with the current
 * model always kept.
 */
export function filterModels(lists: ProviderModels[], query: string, only: ProviderId | null, current: string | null, max: number): ModelGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return lists
    .filter((l) => !only || l.provider === only)
    .map((l) => {
      if (l.status === 'failed') return { provider: l.provider, status: 'failed' as const, message: l.message, models: [], hidden: 0 };
      const found = l.models.filter((m) => {
        const text = fold(`${m.name} ${m.id}`);
        return words.every((w) => text.includes(w));
      });
      const shown = found.slice(0, max);
      const selected = found.find((m) => m.ref === current);
      if (selected && !shown.includes(selected)) shown.unshift(selected);
      return { provider: l.provider, status: 'ok' as const, message: null, models: shown, hidden: found.length - shown.length };
    });
}

/** "US$ 3 / 15" per million tokens; null when the provider gives no price. */
export function priceLabel(m: Pick<ModelOption, 'input' | 'output'>): string | null {
  if (m.input === null && m.output === null) return null;
  return `US$ ${amount(m.input)} / ${amount(m.output)}`;
}

function amount(n: number | null): string {
  if (n === null) return '?';
  const fixed = n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2);
  return fixed.replace(/\.0$/, '').replace('.', ',');
}

function fold(s: string): string {
  return s.toLowerCase().replace(/[áàâã]/g, 'a').replace(/[éê]/g, 'e').replace(/í/g, 'i').replace(/[óôõ]/g, 'o').replace(/ú/g, 'u').replace(/ç/g, 'c');
}
