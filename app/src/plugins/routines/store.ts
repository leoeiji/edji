import type { SQLiteDatabase } from 'expo-sqlite';
import type { NodeTrace } from './graph/run';

/**
 * What graph routines keep in the app's own database (ADR 0044): variables (`set_var`/`get_var`), the
 * keys `once` has seen, and the path of each run through the graph. The routines themselves live in the
 * native `edji-routines.db`. A trace never holds the text of a notification, only what each node did.
 */
export const ROUTINES_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE routines_vars (
        name TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE routines_seen (
        key TEXT PRIMARY KEY,
        at INTEGER NOT NULL
      );
      CREATE TABLE routines_graph_runs (
        queue_id INTEGER PRIMARY KEY,
        routine_id TEXT NOT NULL,
        fired_at INTEGER NOT NULL,
        finished_at INTEGER,
        outcome TEXT NOT NULL,
        detail TEXT NOT NULL,
        trace_json TEXT NOT NULL
      );
      CREATE INDEX routines_graph_runs_routine ON routines_graph_runs (routine_id, fired_at DESC);
    `,
  },
];

export const MAX_VAR_LENGTH = 2000;
/** Runs kept per routine, and how long. */
const KEEP_RUNS = 30;
const KEEP_MS = 30 * 86_400_000;
const SEEN_MS = 7 * 86_400_000;

export async function getVar(db: SQLiteDatabase, name: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM routines_vars WHERE name = ?', name);
  return row?.value ?? null;
}

export async function setVar(db: SQLiteDatabase, name: string, value: string, now = Date.now()): Promise<void> {
  await db.runAsync(
    'INSERT INTO routines_vars (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    name,
    value.slice(0, MAX_VAR_LENGTH),
    now,
  );
}

export async function listVars(db: SQLiteDatabase): Promise<{ name: string; value: string; updatedAt: number }[]> {
  const rows = await db.getAllAsync<{ name: string; value: string; updated_at: number }>('SELECT name, value, updated_at FROM routines_vars ORDER BY name');
  return rows.map((r) => ({ name: r.name, value: r.value, updatedAt: r.updated_at }));
}

/** True when [key] was seen in the last [withinMs]; records it now otherwise. Old keys are dropped. */
export async function seen(db: SQLiteDatabase, key: string, withinMs: number, now = Date.now()): Promise<boolean> {
  await db.runAsync('DELETE FROM routines_seen WHERE at < ?', now - SEEN_MS);
  const row = await db.getFirstAsync<{ at: number }>('SELECT at FROM routines_seen WHERE key = ?', key);
  if (row && now - row.at < withinMs) return true;
  await db.runAsync('INSERT INTO routines_seen (key, at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at', key, now);
  return false;
}

export type GraphRunRecord = {
  queueId: number;
  routineId: string;
  firedAt: number;
  finishedAt: number | null;
  outcome: 'running' | 'waiting' | 'done' | 'skipped' | 'failed' | 'blocked' | 'retry';
  detail: string;
  trace: NodeTrace[];
};

/** Saves or updates the record of a graph run (the queue id is stable across waits). */
export async function saveGraphRun(db: SQLiteDatabase, r: GraphRunRecord): Promise<void> {
  await db.runAsync(
    `INSERT INTO routines_graph_runs (queue_id, routine_id, fired_at, finished_at, outcome, detail, trace_json) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(queue_id) DO UPDATE SET finished_at = excluded.finished_at, outcome = excluded.outcome, detail = excluded.detail, trace_json = excluded.trace_json`,
    r.queueId,
    r.routineId,
    r.firedAt,
    r.finishedAt,
    r.outcome,
    r.detail.slice(0, 160),
    JSON.stringify(r.trace),
  );
  await db.runAsync(
    'DELETE FROM routines_graph_runs WHERE fired_at < ? OR queue_id IN (SELECT queue_id FROM routines_graph_runs WHERE routine_id = ? ORDER BY fired_at DESC LIMIT -1 OFFSET ?)',
    Date.now() - KEEP_MS,
    r.routineId,
    KEEP_RUNS,
  );
}

type Row = { queue_id: number; routine_id: string; fired_at: number; finished_at: number | null; outcome: GraphRunRecord['outcome']; detail: string; trace_json: string };

export async function listGraphRuns(db: SQLiteDatabase, routineId: string | null, limit = 20): Promise<GraphRunRecord[]> {
  const rows = routineId
    ? await db.getAllAsync<Row>('SELECT * FROM routines_graph_runs WHERE routine_id = ? ORDER BY fired_at DESC LIMIT ?', routineId, limit)
    : await db.getAllAsync<Row>('SELECT * FROM routines_graph_runs ORDER BY fired_at DESC LIMIT ?', limit);
  return rows.map((r) => ({
    queueId: r.queue_id,
    routineId: r.routine_id,
    firedAt: r.fired_at,
    finishedAt: r.finished_at,
    outcome: r.outcome,
    detail: r.detail,
    trace: JSON.parse(r.trace_json) as NodeTrace[],
  }));
}
