import type { SQLiteDatabase } from 'expo-sqlite';

type Db = Pick<SQLiteDatabase, 'runAsync' | 'getFirstAsync'>;

/** How long a calendar change can be taken back (ADR 0020). */
export const UNDO_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Schema of the `calendar` plugin, in `edji.db` (ADR 0020): one row per change
 * the Edji made, with what it takes to put it back. `snapshot` is the whole
 * event as the provider had it (description and reminders included); it stays
 * on the device and is deleted after [UNDO_TTL_MS].
 */
export const CALENDAR_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE calendar_undo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        op TEXT NOT NULL CHECK (op IN ('add', 'move', 'cancel')),
        event_id INTEGER NOT NULL,
        instance_begin INTEGER,
        instance_end INTEGER,
        exception_id INTEGER,
        snapshot TEXT,
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        undone_at INTEGER
      );
    `,
  },
];

/**
 * A change the Edji made. `exceptionId`: "only this" on a series added an
 * exception, which the undo puts back instead of touching the series.
 */
export type CalendarChange = {
  id: number;
  op: 'add' | 'move' | 'cancel';
  eventId: number;
  instanceBegin: number | null;
  instanceEnd: number | null;
  exceptionId: number | null;
  snapshot: string | null;
  label: string;
  createdAt: number;
  undoneAt: number | null;
};

type Row = {
  id: number;
  op: CalendarChange['op'];
  event_id: number;
  instance_begin: number | null;
  instance_end: number | null;
  exception_id: number | null;
  snapshot: string | null;
  label: string;
  created_at: number;
  undone_at: number | null;
};

const toChange = (r: Row): CalendarChange => ({
  id: r.id,
  op: r.op,
  eventId: r.event_id,
  instanceBegin: r.instance_begin,
  instanceEnd: r.instance_end,
  exceptionId: r.exception_id,
  snapshot: r.snapshot,
  label: r.label,
  createdAt: r.created_at,
  undoneAt: r.undone_at,
});

/** Stores a change and drops the ones past [UNDO_TTL_MS]. Returns its id. */
export async function recordChange(db: Db, change: Omit<CalendarChange, 'id' | 'createdAt' | 'undoneAt'>, now = Date.now()): Promise<number> {
  await db.runAsync('DELETE FROM calendar_undo WHERE created_at < ?', now - UNDO_TTL_MS);
  const r = await db.runAsync(
    `INSERT INTO calendar_undo (op, event_id, instance_begin, instance_end, exception_id, snapshot, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    change.op,
    change.eventId,
    change.instanceBegin,
    change.instanceEnd,
    change.exceptionId,
    change.snapshot,
    change.label,
    now,
  );
  return r.lastInsertRowId;
}

/** Change [id], or the newest one not taken back yet, within [UNDO_TTL_MS]. */
export async function findChange(db: Db, id: number | null, now = Date.now()): Promise<CalendarChange | null> {
  const since = now - UNDO_TTL_MS;
  const row =
    id === null
      ? await db.getFirstAsync<Row>('SELECT * FROM calendar_undo WHERE undone_at IS NULL AND created_at >= ? ORDER BY id DESC LIMIT 1', since)
      : await db.getFirstAsync<Row>('SELECT * FROM calendar_undo WHERE id = ? AND created_at >= ?', id, since);
  return row ? toChange(row) : null;
}

/** Marks [id] taken back, once: false when it already was. */
export async function markUndone(db: Db, id: number, now = Date.now()): Promise<boolean> {
  const r = await db.runAsync('UPDATE calendar_undo SET undone_at = ? WHERE id = ? AND undone_at IS NULL', now, id);
  return r.changes > 0;
}

/** Undoes [markUndone], when putting the change back failed. */
export async function clearUndone(db: Db, id: number): Promise<void> {
  await db.runAsync('UPDATE calendar_undo SET undone_at = NULL WHERE id = ?', id);
}
