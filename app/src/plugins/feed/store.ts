import type { SQLiteDatabase } from 'expo-sqlite';
import type { Post, PostDraft } from './types';

type Db = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/**
 * Schema of the `feed` plugin, in `edji.db` (ADR 0030). The post's parts are
 * JSON already checked by `parsePostDraft`. `routine_run_id` ties a post to
 * the firing that wrote it, so the notification can open it; unique, so a
 * retried firing never publishes twice.
 */
export const FEED_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE feed_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        topic TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        thumb_json TEXT,
        featured INTEGER NOT NULL DEFAULT 0,
        facts_json TEXT NOT NULL,
        blocks_json TEXT NOT NULL,
        sources_json TEXT NOT NULL,
        routine_run_id INTEGER UNIQUE,
        read_at INTEGER,
        saved INTEGER NOT NULL DEFAULT 0,
        feedback INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX feed_posts_created_at ON feed_posts (created_at);
    `,
  },
];

type Row = {
  id: number;
  created_at: number;
  topic: string;
  title: string;
  summary: string;
  thumb_json: string | null;
  featured: number;
  facts_json: string;
  blocks_json: string;
  sources_json: string;
  routine_run_id: number | null;
  read_at: number | null;
  saved: number;
  feedback: number;
};

function toPost(r: Row): Post {
  return {
    id: r.id,
    createdAt: r.created_at,
    topic: r.topic,
    title: r.title,
    summary: r.summary,
    thumb: r.thumb_json ? JSON.parse(r.thumb_json) : null,
    featured: r.featured === 1,
    facts: JSON.parse(r.facts_json),
    blocks: JSON.parse(r.blocks_json),
    sources: JSON.parse(r.sources_json),
    routineRunId: r.routine_run_id,
    readAt: r.read_at,
    saved: r.saved === 1,
    feedback: r.feedback === 1 ? 1 : r.feedback === -1 ? -1 : 0,
  };
}

/** Posts kept, newest first; older unsaved ones go when a new one arrives. */
export const KEEP_POSTS = 300;

/**
 * Stores a checked post. With [routineRunId], a firing that already
 * published returns its first post instead of a second one.
 */
export async function insertPost(db: Db, draft: PostDraft, now: number, routineRunId: number | null = null): Promise<{ id: number; created: boolean }> {
  if (routineRunId !== null) {
    const existing = await db.getFirstAsync<{ id: number }>('SELECT id FROM feed_posts WHERE routine_run_id = ?', routineRunId);
    if (existing) return { id: existing.id, created: false };
  }
  const r = await db.runAsync(
    `INSERT INTO feed_posts (created_at, topic, title, summary, thumb_json, featured, facts_json, blocks_json, sources_json, routine_run_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    now,
    draft.topic,
    draft.title,
    draft.summary,
    draft.thumb ? JSON.stringify(draft.thumb) : null,
    draft.featured ? 1 : 0,
    JSON.stringify(draft.facts),
    JSON.stringify(draft.blocks),
    JSON.stringify(draft.sources),
    routineRunId,
  );
  await db.runAsync(
    `DELETE FROM feed_posts WHERE saved = 0 AND id NOT IN (SELECT id FROM feed_posts ORDER BY created_at DESC, id DESC LIMIT ?)`,
    KEEP_POSTS,
  );
  return { id: r.lastInsertRowId, created: true };
}

export type PostFilter = 'all' | 'unread' | 'saved';

export async function listPosts(db: Db, filter: PostFilter = 'all', limit = 100): Promise<Post[]> {
  const where = filter === 'unread' ? 'WHERE read_at IS NULL' : filter === 'saved' ? 'WHERE saved = 1' : '';
  const rows = await db.getAllAsync<Row>(`SELECT * FROM feed_posts ${where} ORDER BY created_at DESC, id DESC LIMIT ?`, limit);
  return rows.map(toPost);
}

export async function getPost(db: Db, id: number): Promise<Post | null> {
  const row = await db.getFirstAsync<Row>('SELECT * FROM feed_posts WHERE id = ?', id);
  return row ? toPost(row) : null;
}

export async function postByRun(db: Db, routineRunId: number): Promise<Post | null> {
  const row = await db.getFirstAsync<Row>('SELECT * FROM feed_posts WHERE routine_run_id = ?', routineRunId);
  return row ? toPost(row) : null;
}

export async function countUnread(db: Db): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM feed_posts WHERE read_at IS NULL');
  return r?.n ?? 0;
}

export async function markRead(db: Db, id: number, now: number): Promise<void> {
  await db.runAsync('UPDATE feed_posts SET read_at = ? WHERE id = ? AND read_at IS NULL', now, id);
}

export async function setSaved(db: Db, id: number, saved: boolean): Promise<void> {
  await db.runAsync('UPDATE feed_posts SET saved = ? WHERE id = ?', saved ? 1 : 0, id);
}

/** Useful (1), not useful (-1) or no answer (0); the agent reads it to write better posts. */
export async function setFeedback(db: Db, id: number, feedback: -1 | 0 | 1): Promise<void> {
  await db.runAsync('UPDATE feed_posts SET feedback = ? WHERE id = ?', feedback, id);
}

/** A post the person answered "Esse post foi útil?" about. */
export type Vote = { topic: string; title: string; feedback: -1 | 1 };

/** Posts with a vote created at or after [since], newest first: what the Feed's firings learn from (`tasteText`). */
export async function votesSince(db: Db, since: number, limit = 40): Promise<Vote[]> {
  const rows = await db.getAllAsync<{ topic: string; title: string; feedback: number }>(
    'SELECT topic, title, feedback FROM feed_posts WHERE feedback != 0 AND created_at >= ? ORDER BY created_at DESC, id DESC LIMIT ?',
    since,
    limit,
  );
  return rows.map((r) => ({ topic: r.topic, title: r.title, feedback: r.feedback > 0 ? 1 : -1 }));
}

export async function deletePost(db: Db, id: number): Promise<boolean> {
  const r = await db.runAsync('DELETE FROM feed_posts WHERE id = ?', id);
  return r.changes > 0;
}
