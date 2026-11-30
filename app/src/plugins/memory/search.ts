import type { SQLiteDatabase } from 'expo-sqlite';
import { getEmbedding, loadEmbeddings, memoriesByIds, missingEmbeddings, saveEmbedding, searchText } from './store';
import type { Memory, MemoryKind } from './types';

/**
 * Turns texts into vectors, or null on any failure (no key, offline, bad
 * answer): search then falls back to full text. [model] is stored with each
 * vector, so a new model only means indexing again (ADR 0012).
 */
export type Embedder = { model: string; embed(values: string[], signal?: AbortSignal): Promise<Float32Array[] | null> };

/** How many memories get a vector per search, at most: the rest catch up on later searches. */
export const INDEX_BATCH = 64;
/** Candidates each list gives to the fusion. */
const CANDIDATES = 20;
/** The usual constant of reciprocal rank fusion. */
const RRF_K = 60;

export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Reciprocal rank fusion: ids ranked by the sum of 1 / (k + rank) over the lists, with no weights to tune. */
export function rrf(lists: number[][], k = RRF_K): number[] {
  const score = new Map<number, number>();
  for (const list of lists) list.forEach((id, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (k + rank + 1)));
  return [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
}

/** The text that is embedded: the memory with its people and place, so "com a Marina" matches. */
export function embeddingText(m: Pick<Memory, 'text' | 'people' | 'place'>): string {
  return [m.text, m.people.length ? `com ${m.people.join(', ')}` : '', m.place ? `em ${m.place}` : ''].filter(Boolean).join('; ');
}

/** Gives vectors to up to [limit] memories that lack one from the embedder's model. Returns how many. */
export async function indexMissing(db: SQLiteDatabase, embedder: Embedder, limit = INDEX_BATCH, signal?: AbortSignal): Promise<number> {
  const pending = await missingEmbeddings(db, embedder.model, limit);
  if (pending.length === 0) return 0;
  const vectors = await embedder.embed(pending.map(embeddingText), signal);
  if (!vectors || vectors.length !== pending.length) return 0;
  for (let i = 0; i < pending.length; i++) await saveEmbedding(db, pending[i].id, embedder.model, vectors[i]);
  return pending.length;
}

/**
 * Full text and, with an embedder, meaning: both lists joined by RRF. The
 * query goes to the embedder (the network) only here, when the model asks.
 */
export async function hybridSearch(
  db: SQLiteDatabase,
  query: string,
  opts: { embedder?: Embedder | null; kind?: MemoryKind | null; limit?: number; signal?: AbortSignal } = {},
): Promise<Memory[]> {
  const limit = opts.limit ?? 8;
  const lists: number[][] = [(await searchText(db, query, opts.kind, CANDIDATES)).map((m) => m.id)];
  if (opts.embedder) {
    await indexMissing(db, opts.embedder, INDEX_BATCH, opts.signal);
    const [q] = (await opts.embedder.embed([query], opts.signal)) ?? [];
    if (q) {
      const ranked = (await loadEmbeddings(db, opts.embedder.model, opts.kind))
        .map((e) => ({ id: e.id, score: cosine(q, e.vec) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, CANDIDATES);
      lists.push(ranked.map((r) => r.id));
    }
  }
  return memoriesByIds(db, rrf(lists).slice(0, limit));
}

/** Below this, two memories are not shown as similar. */
export const SIMILAR_MIN = 0.5;

/**
 * Memories close in meaning to [id], from the vectors already stored: no
 * network. Empty while the memory has no vector.
 */
export async function similarTo(db: SQLiteDatabase, id: number, limit = 3): Promise<Memory[]> {
  const own = await getEmbedding(db, id);
  if (!own) return [];
  const ranked = (await loadEmbeddings(db, own.model))
    .filter((e) => e.id !== id)
    .map((e) => ({ id: e.id, score: cosine(own.vec, e.vec) }))
    .filter((r) => r.score >= SIMILAR_MIN)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return memoriesByIds(db, ranked.map((r) => r.id));
}
