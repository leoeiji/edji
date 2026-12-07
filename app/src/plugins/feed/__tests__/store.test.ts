import { applyMigrations } from '@/core/db';
import { openTestDb } from '@/testing/nodeSqlite';
import { FEED_MIGRATIONS, KEEP_POSTS, countUnread, getPost, insertPost, listPosts, markRead, postByRun, setFeedback, setSaved, votesSince } from '../store';
import type { PostDraft } from '../types';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const draft = (title: string): PostDraft => ({
  topic: 'Seu dia',
  title,
  summary: 'Resumo.',
  thumb: { kind: 'number', value: '27°' },
  featured: false,
  facts: [{ label: 'Máx', value: '27°' }],
  blocks: [{ kind: 'text', text: 'Texto.' }],
  sources: [],
});

async function db() {
  const d = openTestDb();
  await d.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(d, 'feed', FEED_MIGRATIONS);
  return d;
}

describe('feed store', () => {
  it('stores a post and reads it back as it was', async () => {
    const d = await db();
    const { id } = await insertPost(d, draft('Bom dia'), 1000);
    expect(await getPost(d, id)).toEqual({ ...draft('Bom dia'), id, createdAt: 1000, readAt: null, saved: false, feedback: 0, routineRunId: null });
  });

  it('publishes once per routine firing, even when retried', async () => {
    const d = await db();
    const first = await insertPost(d, draft('Primeiro'), 1, 7);
    expect(await insertPost(d, draft('De novo'), 2, 7)).toEqual({ id: first.id, created: false });
    expect((await postByRun(d, 7))?.title).toBe('Primeiro');
    expect(await listPosts(d)).toHaveLength(1);
  });

  it('filters unread and saved posts, newest first', async () => {
    const d = await db();
    const a = await insertPost(d, draft('A'), 1);
    const b = await insertPost(d, draft('B'), 2);
    await markRead(d, a.id, 3);
    await setSaved(d, a.id, true);
    await setFeedback(d, b.id, -1);
    expect((await listPosts(d)).map((p) => p.title)).toEqual(['B', 'A']);
    expect((await listPosts(d, 'unread')).map((p) => p.title)).toEqual(['B']);
    expect((await listPosts(d, 'saved')).map((p) => p.title)).toEqual(['A']);
    expect(await countUnread(d)).toBe(1);
    expect((await getPost(d, b.id))?.feedback).toBe(-1);
  });

  it('keeps the newest posts and every saved one', async () => {
    const d = await db();
    const old = await insertPost(d, draft('Guardado'), 0);
    await setSaved(d, old.id, true);
    const gone = await insertPost(d, draft('Velho'), 1);
    for (let i = 0; i < KEEP_POSTS; i++) await insertPost(d, draft(`P${i}`), 10 + i);
    expect(await getPost(d, old.id)).not.toBeNull();
    expect(await getPost(d, gone.id)).toBeNull();
  });

  it('lists the votes since a moment, newest first, without the posts nobody answered', async () => {
    const d = await db();
    const old = await insertPost(d, draft('Antigo'), 1);
    const liked = await insertPost(d, draft('Útil'), 10);
    const disliked = await insertPost(d, draft('Chato'), 20);
    await insertPost(d, draft('Sem voto'), 30);
    await setFeedback(d, old.id, 1);
    await setFeedback(d, liked.id, 1);
    await setFeedback(d, disliked.id, -1);
    expect(await votesSince(d, 5)).toEqual([
      { topic: 'Seu dia', title: 'Chato', feedback: -1 },
      { topic: 'Seu dia', title: 'Útil', feedback: 1 },
    ]);
  });
});
