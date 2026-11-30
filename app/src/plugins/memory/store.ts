import type { SQLiteDatabase } from 'expo-sqlite';
import type { Migration } from '@/core/plugin';
import { fold, type Memory, type MemoryInput, type MemoryKind, type MemorySource } from './types';

/**
 * One table for facts and events, a full-text index kept by triggers
 * (accents ignored, so "sao paulo" finds "São Paulo"), the vectors as BLOBs
 * in a plain table (ADR 0012: the vector is only an index over the rows),
 * and the plugin's own settings.
 */
export const MEMORY_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE memory_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK (kind IN ('fact', 'event')),
        text TEXT NOT NULL,
        occurred_on TEXT,
        people TEXT NOT NULL DEFAULT '[]',
        place TEXT,
        source TEXT NOT NULL CHECK (source IN ('user', 'auto')),
        conversation_id INTEGER,
        message_id INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX memory_items_kind ON memory_items(kind, created_at);
      CREATE INDEX memory_items_occurred ON memory_items(kind, occurred_on);
      CREATE VIRTUAL TABLE memory_fts USING fts5(
        text, people, place,
        content = 'memory_items', content_rowid = 'id',
        tokenize = 'unicode61 remove_diacritics 2'
      );
      CREATE TRIGGER memory_items_ai AFTER INSERT ON memory_items BEGIN
        INSERT INTO memory_fts(rowid, text, people, place) VALUES (new.id, new.text, new.people, new.place);
      END;
      CREATE TRIGGER memory_items_ad AFTER DELETE ON memory_items BEGIN
        INSERT INTO memory_fts(memory_fts, rowid, text, people, place) VALUES ('delete', old.id, old.text, old.people, old.place);
      END;
      CREATE TRIGGER memory_items_au AFTER UPDATE ON memory_items BEGIN
        INSERT INTO memory_fts(memory_fts, rowid, text, people, place) VALUES ('delete', old.id, old.text, old.people, old.place);
        INSERT INTO memory_fts(rowid, text, people, place) VALUES (new.id, new.text, new.people, new.place);
      END;
      CREATE TABLE memory_embeddings (
        item_id INTEGER PRIMARY KEY REFERENCES memory_items(id) ON DELETE CASCADE,
        model TEXT NOT NULL,
        dim INTEGER NOT NULL,
        vec BLOB NOT NULL
      );
      CREATE TABLE memory_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `,
  },
];

type Row = {
  id: number;
  kind: MemoryKind;
  text: string;
  occurred_on: string | null;
  people: string;
  place: string | null;
  source: MemorySource;
  conversation_id: number | null;
  message_id: number | null;
  created_at: number;
  updated_at: number;
};

function toMemory(r: Row): Memory {
  let people: string[] = [];
  try {
    const parsed: unknown = JSON.parse(r.people);
    if (Array.isArray(parsed)) people = parsed.filter((p): p is string => typeof p === 'string');
  } catch {
    // A broken row still shows, without people.
  }
  return {
    id: r.id,
    kind: r.kind,
    text: r.text,
    occurredOn: r.occurred_on,
    people,
    place: r.place,
    source: r.source,
    conversationId: r.conversation_id,
    messageId: r.message_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export type MemoryMeta = { source: MemorySource; conversationId?: number | null; messageId?: number | null; now: number };

export async function addMemory(db: SQLiteDatabase, input: MemoryInput, meta: MemoryMeta): Promise<Memory> {
  const r = await db.runAsync(
    `INSERT INTO memory_items (kind, text, occurred_on, people, place, source, conversation_id, message_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.kind,
    input.text,
    input.occurredOn,
    JSON.stringify(input.people),
    input.place,
    meta.source,
    meta.conversationId ?? null,
    meta.messageId ?? null,
    meta.now,
    meta.now,
  );
  return (await getMemory(db, r.lastInsertRowId))!;
}

export async function getMemory(db: SQLiteDatabase, id: number): Promise<Memory | null> {
  const r = await db.getFirstAsync<Row>('SELECT * FROM memory_items WHERE id = ?', id);
  return r ? toMemory(r) : null;
}

/** Memories of [kind], newest first: by day for events, by when they were noted for facts. */
export async function listMemories(db: SQLiteDatabase, kind: MemoryKind, limit = 500): Promise<Memory[]> {
  const order = kind === 'event' ? 'occurred_on DESC, id DESC' : 'created_at DESC, id DESC';
  const rows = await db.getAllAsync<Row>(`SELECT * FROM memory_items WHERE kind = ? ORDER BY ${order} LIMIT ?`, kind, limit);
  return rows.map(toMemory);
}

export async function countMemories(db: SQLiteDatabase): Promise<Record<MemoryKind, number>> {
  const rows = await db.getAllAsync<{ kind: MemoryKind; n: number }>('SELECT kind, COUNT(*) AS n FROM memory_items GROUP BY kind');
  const counts: Record<MemoryKind, number> = { fact: 0, event: 0 };
  for (const r of rows) counts[r.kind] = r.n;
  return counts;
}

/** Facts noted before [before] (ms), newest first, with how many there are in all. */
export async function factsBefore(db: SQLiteDatabase, before: number, limit: number): Promise<{ facts: Memory[]; total: number }> {
  const rows = await db.getAllAsync<Row>(
    "SELECT * FROM memory_items WHERE kind = 'fact' AND created_at < ? ORDER BY created_at DESC, id DESC LIMIT ?",
    before,
    limit,
  );
  const total = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM memory_items WHERE kind = 'fact' AND created_at < ?", before);
  return { facts: rows.map(toMemory), total: total?.n ?? 0 };
}

/** Events from [from] to [to] (days, inclusive), oldest first; [person] matches a name ignoring case and accents. */
export async function eventsBetween(db: SQLiteDatabase, from: string, to: string, person?: string | null, limit = 30): Promise<Memory[]> {
  const rows = await db.getAllAsync<Row>(
    "SELECT * FROM memory_items WHERE kind = 'event' AND occurred_on >= ? AND occurred_on <= ? ORDER BY occurred_on, id",
    from,
    to,
  );
  const wanted = person ? fold(person) : null;
  return rows
    .map(toMemory)
    .filter((m) => !wanted || m.people.some((p) => fold(p).includes(wanted)))
    .slice(0, limit);
}

/** Changes the text. The old vector no longer matches, so it goes too; the next search makes a new one. */
export async function updateMemoryText(db: SQLiteDatabase, id: number, text: string, now: number): Promise<void> {
  await db.runAsync('UPDATE memory_items SET text = ?, updated_at = ? WHERE id = ?', text, now, id);
  await db.runAsync('DELETE FROM memory_embeddings WHERE item_id = ?', id);
}

/** Deletes the memory and its vector. There is no undo. */
export async function deleteMemory(db: SQLiteDatabase, id: number): Promise<Memory | null> {
  const memory = await getMemory(db, id);
  if (memory) await db.runAsync('DELETE FROM memory_items WHERE id = ?', id);
  return memory;
}

export async function deleteAllMemories(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM memory_items');
}

/** Short words that would match almost everything. */
const STOPWORDS = new Set(
  'a o as os e de da do das dos em no na nos nas um uma uns umas com por para pra que eu me meu minha voce se ao aos'.split(' '),
);

/** An FTS5 query from free text: each word as a prefix, any of them. Null when no word is left. */
export function ftsQuery(text: string): string | null {
  const words = [...new Set(fold(text).split(/[^a-z0-9]+/))].filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return words.length ? words.map((w) => `"${w}"*`).join(' OR ') : null;
}

/** Full-text matches, best first. Runs only on the device. */
export async function searchText(db: SQLiteDatabase, text: string, kind?: MemoryKind | null, limit = 20): Promise<Memory[]> {
  const query = ftsQuery(text);
  if (!query) return [];
  const rows = await db.getAllAsync<Row>(
    `SELECT m.* FROM memory_fts f JOIN memory_items m ON m.id = f.rowid
     WHERE memory_fts MATCH ? AND (? IS NULL OR m.kind = ?)
     ORDER BY bm25(memory_fts) LIMIT ?`,
    query,
    kind ?? null,
    kind ?? null,
    limit,
  );
  return rows.map(toMemory);
}

export async function memoriesByIds(db: SQLiteDatabase, ids: number[]): Promise<Memory[]> {
  if (ids.length === 0) return [];
  const rows = await db.getAllAsync<Row>(`SELECT * FROM memory_items WHERE id IN (${ids.map(() => '?').join(', ')})`, ...ids);
  const byId = new Map(rows.map((r) => [r.id, toMemory(r)]));
  return ids.map((id) => byId.get(id)).filter((m): m is Memory => Boolean(m));
}

// Vectors

export async function saveEmbedding(db: SQLiteDatabase, itemId: number, model: string, vec: Float32Array): Promise<void> {
  await db.runAsync(
    `INSERT INTO memory_embeddings (item_id, model, dim, vec) VALUES (?, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET model = excluded.model, dim = excluded.dim, vec = excluded.vec`,
    itemId,
    model,
    vec.length,
    toBlob(vec),
  );
}

/** Memories with no vector from [model] (none yet, edited, or from an older model), oldest first. */
export async function missingEmbeddings(db: SQLiteDatabase, model: string, limit: number): Promise<Memory[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT m.* FROM memory_items m LEFT JOIN memory_embeddings e ON e.item_id = m.id
     WHERE e.item_id IS NULL OR e.model <> ? ORDER BY m.id LIMIT ?`,
    model,
    limit,
  );
  return rows.map(toMemory);
}

export async function loadEmbeddings(db: SQLiteDatabase, model: string, kind?: MemoryKind | null): Promise<{ id: number; vec: Float32Array }[]> {
  const rows = await db.getAllAsync<{ item_id: number; vec: Uint8Array }>(
    `SELECT e.item_id, e.vec FROM memory_embeddings e JOIN memory_items m ON m.id = e.item_id
     WHERE e.model = ? AND (? IS NULL OR m.kind = ?)`,
    model,
    kind ?? null,
    kind ?? null,
  );
  return rows.map((r) => ({ id: r.item_id, vec: fromBlob(r.vec) }));
}

export async function getEmbedding(db: SQLiteDatabase, itemId: number): Promise<{ model: string; vec: Float32Array } | null> {
  const r = await db.getFirstAsync<{ model: string; vec: Uint8Array }>('SELECT model, vec FROM memory_embeddings WHERE item_id = ?', itemId);
  return r ? { model: r.model, vec: fromBlob(r.vec) } : null;
}

export function toBlob(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer.slice(vec.byteOffset, vec.byteOffset + vec.byteLength));
}

export function fromBlob(blob: Uint8Array): Float32Array {
  const copy = blob.slice(); // aligned, owned buffer
  return new Float32Array(copy.buffer, copy.byteOffset, Math.floor(copy.byteLength / 4));
}

// Settings

/** Whether the light model reads each saved turn for new memories. On unless the person turned it off. */
export const LEARNING_SETTING = 'learning';

export async function isLearning(db: SQLiteDatabase): Promise<boolean> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM memory_settings WHERE key = ?', LEARNING_SETTING);
  return r?.value !== '0';
}

export async function setLearning(db: SQLiteDatabase, on: boolean): Promise<void> {
  await db.runAsync(
    'INSERT INTO memory_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    LEARNING_SETTING,
    on ? '1' : '0',
  );
}
