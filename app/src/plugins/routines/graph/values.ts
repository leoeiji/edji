/** What flows between nodes: text, numbers, yes/no and lists of them. */
export type Json = string | number | boolean | null | Json[];

/** Text form of a value: numbers without trailing zeros, lists joined with a comma. */
export function toText(v: Json | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(10)));
  if (Array.isArray(v)) return v.map(toText).join(', ');
  return String(v);
}

const PT_BR = /^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
const EN_US = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;

/** "R$ 1.234,56" or "1,234.56" or 12 → number; null when it isn't one. */
export function toNumber(v: Json | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.replace(/R\$|\$/g, '').replace(/\s/g, '');
  if (!s) return null;
  if (PT_BR.test(s) && (s.includes(',') || s.includes('.'))) {
    // "1.234" is a thousand in pt-BR; "1.5" has one dot and no comma, so read it as en-US.
    if (s.includes(',') || /\.\d{3}(\.|$)/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  }
  if (EN_US.test(s)) return Number(s.replace(/,/g, ''));
  if (PT_BR.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return null;
}

export function toBool(v: Json | undefined): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (['true', 'sim', 'yes', '1', 's'].includes(s)) return true;
  if (['false', 'não', 'nao', 'no', '0', 'n'].includes(s)) return false;
  return null;
}

/** Epoch ms from a number or an ISO-like date text; null when it isn't a date. */
export function toTime(v: Json | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = Date.parse(v.trim());
  return Number.isNaN(t) ? null : t;
}
