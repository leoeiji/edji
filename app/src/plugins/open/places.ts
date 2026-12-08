import type { SQLiteDatabase } from 'expo-sqlite';

type Db = Pick<SQLiteDatabase, 'runAsync' | 'getFirstAsync' | 'getAllAsync'>;

/**
 * Schema of the `open` plugin, in `edji.db` (ADR 0035): the places the person
 * names ("casa", "trabalho") with the address the maps app is given. They stay
 * on the device; the model only sees a place when a tool returns it.
 */
export const OPEN_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE open_places (
        key TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
];

export type Place = { key: string; name: string; address: string };

/** "Trabalho", "  casa ", "o trabalho" and "meu trampo" are one key: lowercase, no accents, no article or possessive, common synonyms joined. */
export function placeKey(name: string): string {
  const k = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/^(para o|para a|pro|pra|no|na|ao|a|o|meu|minha)\s+/, '')
    .replace(/\s+/g, ' ');
  return ALIASES[k] ?? k;
}

const ALIASES: Record<string, string> = { trampo: 'trabalho', servico: 'trabalho', escritorio: 'trabalho', emprego: 'trabalho', lar: 'casa' };

export async function savePlace(db: Db, name: string, address: string, now: number): Promise<Place> {
  const key = placeKey(name);
  const label = name.trim();
  await db.runAsync(
    `INSERT INTO open_places (key, name, address, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET name = excluded.name, address = excluded.address, updated_at = excluded.updated_at`,
    key,
    label,
    address.trim(),
    now,
  );
  return { key, name: label, address: address.trim() };
}

export async function findPlace(db: Db, name: string): Promise<Place | null> {
  return (await db.getFirstAsync<Place>('SELECT key, name, address FROM open_places WHERE key = ?', placeKey(name))) ?? null;
}

export async function listPlaces(db: Db): Promise<Place[]> {
  return db.getAllAsync<Place>('SELECT key, name, address FROM open_places ORDER BY name');
}

export async function deletePlace(db: Db, name: string): Promise<boolean> {
  const place = await findPlace(db, name);
  if (!place) return false;
  await db.runAsync('DELETE FROM open_places WHERE key = ?', place.key);
  return true;
}
