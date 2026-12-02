import type { SQLiteDatabase } from 'expo-sqlite';
import type { Migration } from '@/core/plugin';
import { DEFAULT_TONE, normalizeTone, type ToneValues } from './tone';

/**
 * Every change to the tone, only ever added: the current tone is the newest
 * row, and a conversation reads the tone as it was when it began, so its
 * instructions stay the same and the provider's cache keeps working.
 */
export const TONE_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE tone_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        changed_at INTEGER NOT NULL,
        tone TEXT NOT NULL
      );
      CREATE INDEX tone_changes_at ON tone_changes(changed_at);
    `,
  },
];

function parse(json: string | undefined): ToneValues {
  if (!json) return { ...DEFAULT_TONE };
  try {
    return normalizeTone(JSON.parse(json));
  } catch {
    return { ...DEFAULT_TONE };
  }
}

/** The tone now; the default when it was never changed. */
export async function currentTone(db: SQLiteDatabase): Promise<ToneValues> {
  const r = await db.getFirstAsync<{ tone: string }>('SELECT tone FROM tone_changes ORDER BY changed_at DESC, id DESC LIMIT 1');
  return parse(r?.tone);
}

/** The tone as it was at [at] (ms): the newest change made before it. */
export async function toneAt(db: SQLiteDatabase, at: number): Promise<ToneValues> {
  const r = await db.getFirstAsync<{ tone: string }>(
    'SELECT tone FROM tone_changes WHERE changed_at <= ? ORDER BY changed_at DESC, id DESC LIMIT 1',
    at,
  );
  return parse(r?.tone);
}

export async function saveTone(db: SQLiteDatabase, values: ToneValues, now: number): Promise<ToneValues> {
  const tone = normalizeTone(values);
  await db.runAsync('INSERT INTO tone_changes (changed_at, tone) VALUES (?, ?)', now, JSON.stringify(tone));
  return tone;
}
