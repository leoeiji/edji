/**
 * A fact is something lasting about the person ("Mora em Curitiba"); an event
 * is something that happened on a day ("Jantou com a Marina"). Both are only
 * ever added: when two facts disagree, the newer one wins when read (ADR 0012).
 */
export type MemoryKind = 'fact' | 'event';

/** `user`: the person asked to remember it; `auto`: the light model read it from a turn. */
export type MemorySource = 'user' | 'auto';

export type Memory = {
  id: number;
  kind: MemoryKind;
  text: string;
  /** `YYYY-MM-DD`; always set for events (the day it was noted, when unknown), null for facts. */
  occurredOn: string | null;
  people: string[];
  place: string | null;
  source: MemorySource;
  /** The conversation and assistant message it came from; kept as plain ids, so deleting a conversation keeps its memories. */
  conversationId: number | null;
  messageId: number | null;
  createdAt: number;
  updatedAt: number;
};

/** What a tool or the extraction asks to store. */
export type MemoryInput = { kind: MemoryKind; text: string; occurredOn: string | null; people: string[]; place: string | null };

export const MAX_MEMORY_TEXT = 300;
export const MAX_PEOPLE = 8;
export const MAX_NAME = 60;

export const KIND_LABEL: Record<MemoryKind, string> = { fact: 'fato', event: 'acontecimento' };

/** A real calendar day as `YYYY-MM-DD`, or null. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? m[0] : null;
}

/** The local calendar day of [ms], as `YYYY-MM-DD`. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Collapses spaces; the text is shown and sent as one line. */
export function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** Lower case without accents, for comparing names and texts. */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Checks a memory from a tool call or the extraction. Events without a day
 * get [today]; facts never carry a day, people or place.
 */
export function parseMemoryInput(raw: Record<string, unknown>, today: string): { ok: true; value: MemoryInput } | { ok: false; reason: string } {
  const kind = raw.kind === 'fact' || raw.kind === 'event' ? raw.kind : null;
  if (!kind) return { ok: false, reason: 'kind deve ser "fact" ou "event".' };
  const text = cleanText(raw.text);
  if (!text) return { ok: false, reason: 'Faltou o texto da memória.' };
  if (text.length > MAX_MEMORY_TEXT) return { ok: false, reason: `Texto longo demais: no máximo ${MAX_MEMORY_TEXT} letras.` };
  if (kind === 'fact') return { ok: true, value: { kind, text, occurredOn: null, people: [], place: null } };
  let occurredOn = today;
  if (raw.date !== undefined && raw.date !== null && raw.date !== '') {
    const day = parseDay(raw.date);
    if (!day) return { ok: false, reason: 'Data inválida: use AAAA-MM-DD.' };
    occurredOn = day;
  }
  const people = Array.isArray(raw.people)
    ? [...new Set(raw.people.map(cleanText).filter((p) => p && p.length <= MAX_NAME))].slice(0, MAX_PEOPLE)
    : [];
  const place = cleanText(raw.place).slice(0, MAX_NAME) || null;
  return { ok: true, value: { kind, text, occurredOn, people, place } };
}
