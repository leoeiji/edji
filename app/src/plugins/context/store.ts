import type { SQLiteDatabase } from 'expo-sqlite';
import type { Migration } from '@/core/plugin';

/** The plugin's own settings; the signals themselves live in the native `edji-signals.db` (ADR 0018). */
export const CONTEXT_MIGRATIONS: Migration[] = [
  { version: 1, sql: 'CREATE TABLE context_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);' },
];

const SHARING = 'share_with_agent';

/** Whether chat and voice turns get the "Contexto" line. On unless the person turned it off. */
export async function isSharing(db: SQLiteDatabase): Promise<boolean> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM context_settings WHERE key = ?', SHARING);
  return r?.value !== '0';
}

export async function setSharing(db: SQLiteDatabase, on: boolean): Promise<void> {
  await db.runAsync(
    'INSERT INTO context_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    SHARING,
    on ? '1' : '0',
  );
}
